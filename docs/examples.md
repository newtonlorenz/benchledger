# What it looks like in real work

Three projects from the sample workshop. Run `npm run demo` to walk through them in the
app. The people, shops and prices are made up. The settings and the mistakes are the
kind every maker knows.

## A box that waters the tomatoes

*3D printing, a milled circuit board, soldering and firmware, over three versions.*

**The goal, in the maker's words.** "Keep the tomatoes on the balcony alive while I am
away for two weeks. One box on the wall that waters two pots when the soil is dry, runs
on 12 V, and never floods the neighbour below."

**From the drawers first.** Claude looked at the stock and found the pump, the
transistors, the inserts and the screws. It wrote the parts list and what has to be true
at the end, such as "Inside stays dry under the tap for 10 minutes".

**Three versions, each with a reason.**

| Version | What happened | What changed next |
|---|---|---|
| v1 | Failed. Water ran in along the whole seam. | A rim that reaches into the box |
| v2 | Needs work. Three sides stayed dry, on the fourth the rim landed on the pump. | The pump sits lower, a gasket cord goes in a groove |
| v3 | Partly built. Everything fits so far, and three of its six checks pass. | |

**One question changed the design.** Claude asked: "How thick is the hose, measured across
the outside?" The shop page said 8.0 mm. The calipers said 8.1 mm, which is why it had never
fitted through the port. The answer is kept as a measurement, and v3 has wider ports.

**Honest about what nobody knows.** Two metres of hose arrived, but nobody has measured
them, so that line says *Check first*. The power supply says *To decide*, because someone has to
choose between a weatherproof one outside and an indoor one with a cable through the window.

**What stayed behind for next time.** Three recipes, for watertight PETG, for milling
copper and for soldering on a milled board, and lessons such as "Give PETG parts longer than 100 mm a 5 mm brim".

## A light mount that crept round the bar

*Two prints and a ride over the cobbles.*

v1 was strong enough and let go with one hand, as it should. Codex asked how it held up on
the ride to work, and the answer came from a phone: "Fine on the smooth road, but it crept
round the bar on the cobbles by the station."

So v1 is marked *Needs work*, with what was learned: bare plastic on a smooth bar cannot
hold it still. v2 has grooves for a strip of old inner tube and a second screw.

While v2 prints, Codex asks one more thing: "How many M3 x 16 screws are left in Drawer 1?"
The drawer is marked as running low, and v2 needs two. Better to know before the print is
done. The number you type also becomes the new count in your stock.

## A walnut tray that is not cut yet

*CNC milling, where a mistake costs an end mill and a good piece of wood.*

The first test pocket in an offcut burned, and the note says why: 24,000 rpm at 900 mm/min
rubs instead of cutting. The second one, at 18,000 rpm and 1800 mm/min, came out clean. It is
now the recipe **Walnut roughing, 6 mm upcut**, and any assistant that plans a walnut job on
this machine starts from it.

Then the end mill hit a clamp. The stock says there are none left, the new one is *On its
way*, and the lesson is on record: run the first lap in the air after moving anything on
the table.

The project waits in *Getting parts* until the walnut is bought. BenchLedger shows two
offers with their prices and links. You place the order.

## The same thing every time

1. Say what you want and why.
2. Let the assistant look in your drawers before it plans.
3. Decide what has to be true at the end.
4. Make it, and write down how it went. A photo and one sentence are enough.
5. When it is not right, say what you learned and start the next version.

The [glossary](words.md) explains the words in *italics*.
