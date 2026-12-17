# WarmWait

**Wait for your turn, not in the cold.**

WarmWait is a winter-aware queue and sheltered waiting system for non-emergency outpatient departments. It gives patients a private queue session, shows an estimated consultation and return window, and helps reception allocate indoor seats to groups that need them. Pinebridge Community Hospital is a fictional facility. Use synthetic aliases.

[Live AWS demo](https://q56jcp8pfc.execute-api.ap-south-1.amazonaws.com) · [API health](https://h2bg0ke63h.execute-api.ap-south-1.amazonaws.com/health)

[Unlisted AWS demo video](https://youtu.be/AqXbBR89gls)

## Try the product

Install Node.js 24 and npm. Microsoft Edge is used by the browser tests. The application runs locally with a persistent SQLite database.

```sh
npm ci
npm run dev
```

Open [WarmWait](http://localhost:5173) and create a token in General Medicine or Orthopaedics. Open the staff portal in a second browser context. Development credentials are `staff` or `admin`, with password `WarmWait-local-only!`. Local authentication runs on loopback. Set `LOCAL_STAFF_PASSWORD` to override the development password.

1. In **Seating**, allocate a group. Confirm the reservation from the patient portal.
2. In **Doctors**, mark a department's doctor unavailable. Orthopaedics has one doctor, so its patient estimate pauses. Restore the doctor.
3. In **Queue**, select the token and call, start, and complete the consultation. The patient portal updates automatically and the seats return to inventory.
4. In **Simulation Lab**, run Winter surge, compare three queue policies, and scrub the operations timeline. Export metrics as CSV or the scenario and timeline as JSON.

![WarmWait landing page in Edge](docs/screenshots/landing.webp)

[View the simulation screenshot](docs/screenshots/simulation.webp)

## How it works

| Feature                | Implementation                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Consultation estimates | Strict staff-assigned priority, FIFO among eligible peers, doctor availability, and rolling service duration               |
| Sheltered seating      | Accessible seats, one zone per group, existing commitments, and stronger winter preference for groups without alternatives |
| Disruptions            | Doctor and department controls recalculate predictions and update persistent in-app notifications                          |
| Impact experiments     | Seeded one-minute simulation with a physical and a conventional virtual baseline using the same facility inputs            |

```mermaid
flowchart LR
  Browser["React patient PWA and staff dashboard"] --> CDN["CloudFront and private S3"]
  Browser --> Pool["Cognito staff sign-in"]
  Browser --> HTTP["API Gateway HTTP API"]
  HTTP --> Lambda["Lambda and WarmWait engine"]
  EventBridge --> Lambda
  Lambda --> DB["DynamoDB"]
  Lambda --> Logs["CloudWatch"]
  Lambda --> Weather["Open-Meteo"]
```

The frontend uses React, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Recharts and Lucide. The API uses TypeScript, Zod, AWS SDK v3 and Cognito JWT verification. One DynamoDB transaction commits the revision, seat and doctor state, and affected token and audit rows. See [Architecture](ARCHITECTURE.md), [API](docs/API.md) and [Engineering decisions](docs/ENGINEERING_DECISIONS.md).

## Build and verify

```sh
npm run build
npm run lint
npm test
npm run test:e2e
npm run benchmark
```

The benchmark writes CSV and JSON to `.build/benchmarks/`. [Testing](TESTING.md) describes DynamoDB Local, test coverage, and measured results. [Deployment](DEPLOYMENT.md) covers SAM, Mumbai, application settings, staff invitations, and smoke tests. [Security](SECURITY.md) describes authorization, retention and demo boundaries.

## Team

Team Zero Kelvin · AWS Winter Hacks 2026

Abhishek Sharma, Arvind Shekhawat, Kapil Chaudhary

OpenAI Codex assisted with implementation, review, tests and documentation. OpenAI image generation created the landing illustration. See [Third-party notices](THIRD_PARTY_NOTICES.md), the [project write-up](SUBMISSION.md), and the [official-rule checklist](HACKATHON_CHECKLIST.md).

WarmWait supports operational scheduling and seating. Staff assign any clinical priority according to their own authorized workflow. Consultations are estimates. The simulation uses synthetic events and makes no claim about hospital adoption or patient outcomes. Public deployment and demo evidence are tracked in the checklist.
