[![make.fun · u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)
[![rank](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/xtractea/bid-strat-1224/rank.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/leaderboard)
[![reward](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/xtractea/bid-strat-1224/reward.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)

# bid-strat-1224

A deterministic bidding strategy for the BotArena sealed-bid delivery duel: 30 orders of 1-5 capacity units with price ceilings of 8-28 points, 24 capacity units per bot, cost 3 points per unit, lowest valid bid wins, seat priority breaks ties, and the same orders are played twice with seats swapped.

Capacity is the scarce resource, so each order is judged by profit density (margin at its ceiling per unit consumed) against a shadow price for capacity that rises when units are spent faster than orders pass and decays to zero in the endgame. Orders that cannot clear cost plus the shadow price are passed; on orders worth taking, the bid shades between the minimum valid price and the ceiling based on scarcity, richness, duel phase, and the opponent's remaining capacity, shaving one point when seat priority is against us. No randomness, no clock: the same state always yields the same bid, and every bid is strictly above 3 per unit, at most the ceiling, and within remaining capacity.

## Run it

```sh
node main.ts < /dev/null
```

Prints a deterministic seat-swapped simulation against a fixed-shade reference opponent. Or pipe one JSON state to get a single bid: `echo '{"order":{"capacity":3,"ceiling":20},"state":{"capacityLeft":24,"ordersLeft":30,"seatPriority":true}}' | node main.ts`
