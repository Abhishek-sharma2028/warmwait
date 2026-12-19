# WarmWait · Team Zero Kelvin

**Wait for your turn, not in the cold.**

Winter can turn an outpatient queue into an outdoor waiting area. Hospitals have limited indoor space, and a single doctor interruption can change when dozens of patients need to return. Families with attendants or accessible seating needs can struggle to find a sheltered place together.

WarmWait gives patients a private digital token with an estimated consultation time. Patients with a suitable sheltered alternative may receive an adaptive return window. Reception can register walk-ins, set clinical priority, allocate indoor seats together, and manage doctor availability. Changes recalculate estimates and create persistent in-app notices.

The scheduling engine assigns each compatible doctor a consultation lane and uses recent service history for uncertainty. Seat allocation respects zone, group size, accessibility, existing holds, and access to sheltered alternatives. DynamoDB transactions protect capacity and consultation assignments from concurrent requests. The SAM design uses API Gateway, Lambda, DynamoDB, Cognito, EventBridge, CloudWatch, private S3 and CloudFront. See the [checklist](HACKATHON_CHECKLIST.md) for verified deployment status.

In the reproducible winter surge experiment (seed `26017`), the physical queue accumulated 957 outdoor person-minutes, conventional virtual queue 155, and WarmWait 306. WarmWait reduced physical waiting exposure by 68.0% and returned some groups earlier than the virtual baseline. Results are simulated. The separate lab exposes this trade-off in its metric table and digital twin.

Team Zero Kelvin · Abhishek Sharma, Arvind Shekhawat, Kapil Chaudhary, and Niket Malik

AI tools · OpenAI Codex and OpenAI image generation

## Recording script · approximately 2:45

| Time      | Narration and screen evidence                                                                                                                                                                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:20 | “Winter clinic queues leave some visitors outdoors while reception manages limited seats and unpredictable service. WarmWait lets patients follow their turn and helps reception find them shelter.” Show the live landing page.                                                               |
| 0:20–0:45 | “This visitor checks into Orthopaedics with a synthetic alias and an accessibility request. This is the display token and the consultation estimate.” Open a real patient session and leave it visible.                                                                                        |
| 0:45–1:12 | “Reception sees the same token. This group's seats must be together and include an accessible seat.” Open the authenticated staff app, allocate the seats, and show patient confirmation.                                                                                                      |
| 1:12–1:42 | “Orthopaedics has one doctor. When staff marks that doctor unavailable, the service estimate pauses. Once the doctor returns, staff can call and complete the visit.” Show the change in both sessions and the released seats.                                                                 |
| 1:42–2:12 | “The simulation holds arrivals, doctors and seats fixed. Under a winter surge scenario, WarmWait reduces modeled cold exposure versus the physical queue. The virtual queue has a lower outdoor total here, so compare missed turns alongside it.” Run seed 26017 and scrub the room timeline. |
| 2:12–2:36 | “API Gateway invokes Lambda. DynamoDB protects the token, seats and doctor assignment in a single revision-checked transaction. Cognito scopes staff access. EventBridge runs reminders and holds.” Show successful AWS requests and the DynamoDB record with sensitive fields hidden.         |
| 2:36–2:45 | “WarmWait gives patients a clearer turn and makes scarce shelter easier for reception to manage.” End on the product.                                                                                                                                                                          |

### Recording checklist

- Verify the AWS frontend and API endpoints, managed staff login, and DynamoDB persistence before recording any AWS claim.
- Use invented patient names and omit secrets, passwords, private cloud account data and student information from the recording.
- Keep browser zoom readable. Use independent patient and staff contexts for the live workflow.
- Record the actual screen under three minutes. Replay the exported video to check pacing and readable evidence.
- After team authorization, publish the repository and upload the YouTube video as public or unlisted. Check both links signed out.
- Submit once for Zero Kelvin through the organizer's form before midnight IST at the end of December 20.

[Verified deployment](https://q56jcp8pfc.execute-api.ap-south-1.amazonaws.com). [Public repository](https://github.com/Abhishek-sharma2028/warmwait) · [Unlisted AWS demo video](https://youtu.be/3Ds2f0TbicA)
