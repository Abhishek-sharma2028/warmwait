# Testing and benchmark evidence

## Executed checks

| Check                                                                   | Result                                                                             |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `npm run build`                                                         | TypeScript checked, Node.js 24 Lambda bundled and Vite built the React app         |
| `npm run lint`                                                          | Passed                                                                             |
| `npm audit --omit=dev`                                                  | Zero vulnerabilities reported by the npm registry during this run                  |
| `npm test`                                                              | 13 passed. Ten deterministic unit tests and three HTTP integration tests on SQLite |
| `DYNAMODB_ENDPOINT=http://127.0.0.1:8000 npm test -- tests/integration` | Three HTTP integration tests passed on DynamoDB Local                              |
| `npm run test:e2e`                                                      | Two Playwright scenarios passed in Microsoft Edge                                  |
| `cfn-lint -t infrastructure/template.yaml -r ap-south-1`                | Passed, including SAM transform validation                                         |
| `npm run benchmark`                                                     | Eight scenarios executed. CSV and JSON outputs written                             |
| Cloud deployment and managed Cognito authentication                     | Passed on the regional deployment. Cloud HTTP smoke verified DynamoDB persistence, idempotency, denied unauthenticated access, and SPA routes. Edge verified Cognito staff sign-in, browser check-in, seat confirmation, doctor disruption, consultation completion, seat release, and the live comparison.                                         |

The initial concurrent seating test allowed two groups because the fixture supplied two independently feasible zones. The final fixture takes one seat out of service so exactly one five-person group can fit. The test then verifies one reservation succeeds, the competing request receives a conflict, the seats return after service, and the second group can receive them. A concurrent doctor request similarly yields one success and one conflict. HTTP tests cover duplicate idempotency keys, unique numbering, refusal of unknown patient credentials, staff and admin boundaries, and configured facility scope.

For DynamoDB Local, use the AWS [DynamoDB Local guide](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) to start the emulator. Then use:

```powershell
$env:DYNAMODB_ENDPOINT='http://127.0.0.1:8000'
npm test -- tests/integration
Remove-Item Env:DYNAMODB_ENDPOINT
```

The integration suite creates an isolated table, verifies live HTTP traffic, then removes its own test table. The Playwright workflow uses separate Android-sized patient and desktop staff browser contexts, then checks reservation, doctor interruption, consultation, completion, seat reuse, page refresh, offline transition, staff authorization and audit results. The second test verifies public navigation, patient localization, desktop width and simulation export. The environment did not exercise physical mobile devices or assistive technologies.

## Measured simulation results

All numbers are **simulated outdoor waiting person-minutes**, using seed `26017`. Run `npm run benchmark` to reproduce them. Each row reuses the same inputs for the three policies.

| Scenario                                 | Physical | Virtual | WarmWait |
| ---------------------------------------- | -------: | ------: | -------: |
| Ordinary day                             |      130 |       0 |        0 |
| Winter surge                             |      957 |     155 |      306 |
| Limited seating                          |    1,991 |     978 |    1,205 |
| Doctor interruption                      |    1,546 |     102 |      100 |
| Late arrivals                            |    1,026 |     193 |      345 |
| Seat contention                          |    5,087 |   2,197 |    2,801 |
| Weather unavailable with manual fallback |      957 |     155 |      306 |
| Few sheltered alternatives               |      957 |     817 |      858 |

The winter-surge scenario produced 68.0% fewer outdoor person-minutes than the physical queue. The conventional virtual policy was stronger on that metric in five scenarios. In winter surge, all three policies completed 46 consultations. WarmWait recorded two missed turns compared with four in the virtual queue, with eight versus 14 doctor idle minutes. WarmWait's earlier return window exposes patients to extra on-site time when they return to a full waiting area. Compare missed turns, idle doctor time and throughput before interpreting that trade-off. The weather-unavailable preset deliberately uses the same manual mode as the winter-surge run, so the matching result is expected.

The simulation uses one-minute time steps and reports group-weighted outdoor person-minutes. It counts remote waiting only for visits assigned a sheltered alternative. Physical visitors stay on site and use FIFO seats. A conventional virtual session takes one initial return window and uses FIFO inventory after returning. WarmWait runs its live forecast and seating functions against synthetic state. Service interruptions pause new consultations and preserve existing service. No-show behavior, service and travel durations come from one fixed seeded workload shared by the policies. Mean prediction error uses the initial estimate and actual simulated start only for completed visits with forecasts. FIFO inversion rate compares comparable served arrivals with equal priority. The public lab samples long visual timelines to bound payload size while measuring every simulated minute.

Travel is represented by a return-time delay without a separate time-in-transit exposure estimate. Data are synthetic and the experiment does not establish outcomes in a real facility.

The local browser rehearsal records the same synthetic workflow against DynamoDB Local. Run
ode scripts/record-rehearsal.mjs with the dev app running to reproduce it. The recording is written to .local/rehearsal/warmwait-local-rehearsal.webm and is separate from the final AWS demo.

## December 19 pre-submission audit

- Production build, lint, SAM validation, and npm production dependency audit passed. The dependency audit reported zero known vulnerabilities.
- 13 unit and SQLite integration tests, 3 DynamoDB Local integration tests, and 2 Microsoft Edge end-to-end tests passed. Coverage includes queue order, seat accessibility and contention, disruption recovery, offline behavior, Hindi, CSV export, and staff and administrator access boundaries.
- The live AWS smoke test passed, including browser CORS, persisted idempotent check-in, authorization, deep links, and verified WebP image bytes. A fresh mobile-width browser also confirmed patient check-in, reload persistence, in-app notification acknowledgement, cancellation, staff route protection, and the three-policy simulation. A fresh browser confirmed the deployed four-person credits and Cognito hosted sign-in redirect. Authenticated staff mutations were rerun in the local browser suite; the earlier regional AWS test exercised the authenticated Cognito and staff workflow.
- All eight benchmark scenarios ran again. The winter surge returned 957 physical, 155 virtual, and 306 WarmWait outdoor person-minutes.
- The public repository and 97-second unlisted video opened signed out. The official team roster includes Abhishek Sharma, Arvind Shekhawat, Kapil Chaudhary, and Niket Malik. Receipt and individual eligibility remain separate from this technical audit.
