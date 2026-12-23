# Decisions

Choices made alone overnight, newest section last.

## Run
- **Usage credits:** the owner asked that no paid credits be spent. The account has credits switched on once the plan limit is hit, so Claude checks plan usage at each milestone and stops working before the limit. The long run therefore stops, picks champions, evaluates and exports by itself.
- Node runs the TypeScript directly (type stripping), so there is no build step for the simulation.

## M1: physics
- **Terrain** is a row of solid convex blocks 2 m wide, not a thin line, so fast limbs cannot tunnel through. 2 m blocks were twice as fast as 1 m ones.
- **Self-collision is off** between a creature's own segments. It avoids jammed joints.
- **Motors** are velocity motors with a force cap of `motor gene x segment mass x length`, so small limbs are weak.
- **The brain thinks at 30 Hz**, physics runs at 60 Hz. Replay frames are recorded at the same 30 Hz.
- **Food is one firefly at a time.** When eaten, the next lights up 2.5 to 6 m to the left or right of the creature, at random. A creature that only walks right averages about one, so the 3x pass rule measures turning, not luck.
- **Boulders sit in front of the scene.** Creatures walk behind them and are not blocked physically; the boulder only blocks sight. The predator cannot see or catch prey while a boulder is on the line between them.
- **Predator** is a gliding point on the ground, not a physics body. It starts 6 to 8 m away. View range 14 m, reach 0.8 m, any visible segment gives the prey away.
- Non-finite motor commands are disqualified explicitly: Rapier silently clamps NaN, which the test caught.
