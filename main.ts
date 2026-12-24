// Deterministic BotArena bidding strategy.
//
// How it chooses a bid (short note):
//   Capacity is the scarce resource (24 units against 30 orders of 1-5),
//   so every order is judged by profit density: the margin available at
//   its ceiling, per capacity unit it would consume. A shadow price for
//   capacity rises when remaining capacity is tight relative to the
//   orders still to come and falls toward zero in the endgame, when
//   unused capacity is worthless. Orders whose ceiling cannot clear
//   cost plus the shadow price are passed. On orders worth taking, the
//   bid shades between the minimum valid price (just above 3/unit) and
//   the ceiling: the scarcer capacity is, the closer to the ceiling we
//   bid (winning cheaply is less important than not wasting units);
//   late in the duel we bid near the floor to convert leftover units.
//   Seat priority breaks ties, so without it we shave one extra point
//   when that stays valid. No randomness, no clock, no I/O in the
//   decision: the same state always yields the same bid.
//
// Bids are total points for the whole order. A bid is valid iff it is
// strictly above 3 * capacity, at most the ceiling, and capacity left
// covers the order. Returning null means pass (no valid bid offered).

export interface Order {
  capacity: number; // 1..5
  ceiling: number; // 8..28, total points
}

export interface DuelState {
  capacityLeft: number; // our remaining units, starts at 24
  ordersLeft: number; // orders still to come, including this one (30..1)
  seatPriority: boolean; // true if we win equal bids this game
  opponentCapacityLeft?: number; // if known
}

const COST_PER_UNIT = 3;
const START_CAPACITY = 24;
const TOTAL_ORDERS = 30;

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

// Expected profit density of a typical future order, in points per unit.
// Ceilings average ~18 for ~3 units, so a won order at a shaded price
// nets roughly 2 points per unit; this anchors the shadow price scale.
const TYPICAL_DENSITY = 2.0;

export function shadowPrice(state: DuelState): number {
  // Fraction of the duel elapsed and of capacity already spent.
  const elapsed = 1 - state.ordersLeft / TOTAL_ORDERS;
  const spent = 1 - state.capacityLeft / START_CAPACITY;
  // If we have spent capacity faster than orders have passed, units are
  // scarce and each one must earn more; if we are behind, loosen up.
  const pressure = spent - elapsed; // -1..1
  // Endgame decay: with few orders left, holding capacity has no value.
  const endgame = clamp(state.ordersLeft / 8, 0, 1);
  return Math.max(0, TYPICAL_DENSITY * (0.55 + pressure) * endgame);
}

export function chooseBid(order: Order, state: DuelState): number | null {
  const cap = Math.floor(order.capacity);
  const ceiling = Math.floor(order.ceiling);
  if (cap < 1 || cap > state.capacityLeft) return null;

  const floorBid = COST_PER_UNIT * cap + 1; // lowest valid integer bid
  if (ceiling < floorBid) return null; // cannot bid profitably at all

  const density = (ceiling - COST_PER_UNIT * cap) / cap;
  const shadow = shadowPrice(state);

  // Pass orders that do not beat the opportunity cost of their units,
  // unless it is so late that units would otherwise expire unused.
  const desperate = state.ordersLeft <= 3 && state.capacityLeft >= cap;
  // Early on, demand a premium over the shadow price: with 90 units of
  // demand chasing 48 units of supply, a merely average order is not
  // worth a unit that a later rich order would pay more for.
  const gate = shadow * (state.ordersLeft > 12 ? 1.5 : 1.0);
  if (density < gate && !desperate) return null;

  // Shade factor: 0 = bid the floor, 1 = bid the ceiling.
  // Scarce capacity (high shadow) and rich orders (high density) push
  // the bid up; the endgame pushes it down toward the floor.
  const scarcity = clamp(shadow / TYPICAL_DENSITY, 0, 1);
  const richness = clamp(density / 6, 0, 1);
  const late = clamp(1 - state.ordersLeft / TOTAL_ORDERS, 0, 1);
  let shade = 0.14 + 0.38 * scarcity + 0.22 * richness - 0.28 * late * late;

  // Competition adjustment: an opponent still holding most of its 24
  // units will contest this order, so bid keener; an opponent nearly
  // out of capacity cannot punish a higher bid, so keep the margin.
  if (state.opponentCapacityLeft !== undefined) {
    const oppShare = clamp(state.opponentCapacityLeft / START_CAPACITY, 0, 1);
    shade += 0.14 * (0.5 - oppShare);
    if (state.opponentCapacityLeft < cap) shade = 0.95; // uncontested
  }
  shade = clamp(shade, 0.02, 0.95);

  let bid = Math.round(floorBid + shade * (ceiling - floorBid));

  // Without seat priority a tie loses, so undercut the round number by
  // one point when validity survives; with priority, ties are free wins.
  if (!state.seatPriority && bid > floorBid) bid -= 1;

  bid = clamp(bid, floorBid, ceiling);
  return bid;
}

// ---------------------------------------------------------------------
// Self-contained duel simulation (also the CLI demo). A fixed-seed LCG
// generates the 30 orders so two runs are byte-identical; the same
// orders are played twice with seats swapped, per the duel rules.
// The reference opponent bids a fixed shade of every ceiling it can
// afford, which makes it a reasonable deterministic sparring partner.

function makeOrders(seed: number): Order[] {
  let s = seed >>> 0;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const orders: Order[] = [];
  for (let i = 0; i < TOTAL_ORDERS; i++) {
    orders.push({
      capacity: 1 + Math.floor(next() * 5),
      ceiling: 8 + Math.floor(next() * 21),
    });
  }
  return orders;
}

function referenceBid(order: Order, capacityLeft: number): number | null {
  const floorBid = COST_PER_UNIT * order.capacity + 1;
  if (order.capacity > capacityLeft || order.ceiling < floorBid) return null;
  return Math.round(floorBid + 0.45 * (order.ceiling - floorBid));
}

interface GameResult {
  profit: number;
  opponentProfit: number;
  won: number;
  capacityLeft: number;
  log: string[];
}

function playGame(orders: Order[], weHavePriority: boolean): GameResult {
  let ours = START_CAPACITY;
  let theirs = START_CAPACITY;
  let profit = 0;
  let opponentProfit = 0;
  let won = 0;
  const log: string[] = [];
  orders.forEach((order, i) => {
    const mine = chooseBid(order, {
      capacityLeft: ours,
      ordersLeft: orders.length - i,
      seatPriority: weHavePriority,
      opponentCapacityLeft: theirs,
    });
    const theirsBid = referenceBid(order, theirs);
    let winner = "none";
    if (mine !== null && theirsBid !== null) {
      if (mine < theirsBid || (mine === theirsBid && weHavePriority)) winner = "us";
      else winner = "them";
    } else if (mine !== null) winner = "us";
    else if (theirsBid !== null) winner = "them";
    if (winner === "us" && mine !== null) {
      ours -= order.capacity;
      profit += mine - COST_PER_UNIT * order.capacity;
      won++;
    } else if (winner === "them" && theirsBid !== null) {
      theirs -= order.capacity;
      opponentProfit += theirsBid - COST_PER_UNIT * order.capacity;
    }
    log.push(
      `#${i + 1} cap=${order.capacity} ceil=${order.ceiling} ` +
        `us=${mine ?? "pass"} them=${theirsBid ?? "pass"} -> ${winner}`,
    );
  });
  return { profit, opponentProfit, won, capacityLeft: ours, log };
}

export function simulate(seed = 20261224): string {
  const orders = makeOrders(seed);
  const a = playGame(orders, true);
  const b = playGame(orders, false);
  const lines = [
    `seed=${seed} orders=${orders.length}`,
    `game A (we hold seat priority): profit=${a.profit} opponent=${a.opponentProfit} won=${a.won} capacityLeft=${a.capacityLeft}`,
    `game B (seats swapped):         profit=${b.profit} opponent=${b.opponentProfit} won=${b.won} capacityLeft=${b.capacityLeft}`,
    `total profit=${a.profit + b.profit} opponent=${a.opponentProfit + b.opponentProfit}`,
    ...a.log,
  ];
  return lines.join("\n");
}

// CLI: with a JSON state on stdin, answer one bid; otherwise print the
// deterministic seat-swapped simulation. Example stdin:
//   {"order":{"capacity":3,"ceiling":20},
//    "state":{"capacityLeft":24,"ordersLeft":30,"seatPriority":true}}
async function main(): Promise<void> {
  let input = "";
  if (!process.stdin.isTTY) {
    for await (const chunk of process.stdin) input += chunk;
  }
  const trimmed = input.trim();
  if (trimmed.length > 0) {
    const parsed = JSON.parse(trimmed);
    const bid = chooseBid(parsed.order, parsed.state);
    process.stdout.write(JSON.stringify({ bid }) + "\n");
    return;
  }
  process.stdout.write(simulate() + "\n");
}

const invokedDirectly =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  /main\.ts$/.test(process.argv[1]);
if (invokedDirectly) {
  main();
}
