# Small command guide

Run these from the source root via `npm run rc -- …`. The packaged binary is named `realitycheck`.

| Command | Use it when |
| --- | --- |
| `doctor` | Verify that Node and the local Chromium installation can start. |
| `quick --out ./first-report` | See one real, included red/green example with its replay. |
| `review ./dist --out ./qa` | Inspect four opening sizes of a local static build and make an editable QA workspace. |
| `review ./old-dist --candidate ./new-dist --out ./qa-two` | Set up two distinct builds for authored comparisons. |
| `profiles` | Read the measurable differences between input profiles. Profiles do not model human enjoyment. |
| `init ./my-project` | Generate a disposable two-edition sample and manifest in a new folder. |
| `compare --project ./my-project/project.json --before before --after after --confirm 3 --out ./my-results` | Run the same explicit checks on both builds, confirm and reduce differences. |

Use `node run.mjs add ./project.json ./NAME.recipe.json --run` **inside the generated QA folder** to run an editor-created recipe. Use a new output directory rather than overwriting evidence. Reports and traces may contain user input or page text.

Exit **0** means the command completed without a disqualifying result; **1** reports an observed broken requirement or regression; **2** can mean blocked/inconclusive evidence or a setup/usage error. Read the report or diagnostic; do not infer a product bug from an exit code alone.

For ready-made geometry, timing and keyboard examples inspect `examples/`. The full input and expectation schema lives in `schema/realitycheck.schema.json`. The package allows only trusted local static builds, not arbitrary live web URLs. If your app needs a backend, prepare a disposable static demo with bundled assets; do not use production sessions.
