# AWS deployment

The SAM stack targets Node.js 24 on Lambda and defaults to Mumbai (`ap-south-1`). It defines API Gateway, DynamoDB, a Cognito user pool and roles, EventBridge, CloudWatch, IAM, the private S3 frontend bucket, and CloudFront OAC.

## Automated path

Run this from a Bash shell with Node.js 24, npm, curl, AWS CLI v2 and AWS SAM CLI. In Edge, the AWS console's CloudShell can use the existing signed-in AWS session once the account provides a CloudShell environment. Upload a clean source archive to CloudShell, extract it into your home directory, and run from the repository root. Avoid including `.env`, `node_modules`, databases and browser traces in the archive. An already configured AWS CLI SSO session is also compatible.

```sh
export WARMWAIT_EXPECTED_ACCOUNT="<authorized-12-digit-account-id>"
export WARMWAIT_REGION=ap-south-1
bash scripts/deploy.sh
```

The script verifies the account, builds the backend, validates SAM, deploys the named stack, seeds synthetic configuration, builds the site with CloudFormation outputs, publishes static files, invalidates CloudFront, and runs smoke checks. Set `WARMWAIT_STACK` or `WARMWAIT_ENVIRONMENT` for a separate environment. Set `WARMWAIT_WEATHER=disabled` to use manual winter mode without sending a weather request. CloudFront distribution propagation can take several minutes.

The deployer needs permissions to manage this stack and its IAM role, regional Lambda/HTTP API/DynamoDB/Cognito/EventBridge/CloudWatch resources, packaging and frontend S3 objects, plus CloudFront and OAC. The Lambda runtime role only reads and mutates the application's table and writes logs. Never paste permanent AWS keys into a shell command or store them in the repository.

## Edge console fallback

Build with `npm run build:api`. Zip `.build/lambda/index.cjs` at the archive root. Upload the zip to a private S3 artifact bucket in the same AWS region. Copy `infrastructure/template.yaml` to a packaging directory and substitute its local `CodeUri` with the private artifact's S3 URI. Upload the packaged template through the CloudFormation create-stack wizard. Acknowledge IAM resources and choose the Mumbai region.

Read `ApiUrl`, `FrontendUrl`, `FrontendBucketName`, `CognitoDomain`, and `CognitoClientId` from the stack outputs. Set `VITE_API_URL`, `VITE_COGNITO_DOMAIN` and `VITE_COGNITO_CLIENT_ID` to those values and run `npx vite build`. Upload the contents of `dist/web` to the frontend bucket root with the existing `assets`, `images` and `icons` prefixes. The first scheduled reconciliation or successful check-in initializes the synthetic facility state when the table is empty. The seed script can initialize it explicitly when the AWS CLI is available.

## Account invitations and verification

In Cognito, select the stack's pool. An administrator creates an authorized staff account, sets its `custom:facility_id` to `pinebridge`, and assigns `staff` or `admin`. Give the intended account owner the first-sign-in process through an approved channel. Reviewer access should use its own limited demo account. Do not publish credentials or privileged console screens in the demo.

Use `API_URL` and `FRONTEND_URL` with `node scripts/smoke.mjs` to verify DynamoDB health, create/read/retry/cancel a synthetic patient record, check authorization gates and refresh nested routes. Separately authenticate to the hosted staff app and run the full patient/staff journey. EventBridge activities appear in Lambda logs. Record deploy and browser evidence before claiming live functionality.

## Cost and cleanup

Typical cost drivers are request counts, DynamoDB transactions, CloudWatch ingestion, S3 storage and CloudFront downloads. Review usage against the team's account limits or credits and track cost for the named stack. A deployment can incur charges even with low usage. Prefix throttling reduces bursts without providing a billing ceiling.

For cleanup, identify the intended account, stack, distribution and artifact/hosting buckets. Export any authorized evidence. CloudFormation cannot delete a nonempty frontend bucket. Only after the owner approves, empty the exact bucket, delete the named stack, and remove its dedicated artifacts. Stack deletion removes the demo DynamoDB table and Cognito pool. The packaging bucket may be managed by SAM or created separately and should only be removed if dedicated to WarmWait.

## Current AWS deployment state

The signed-in Edge console created the private artifact bucket `warmwait-demo-build-367065217151` in Mumbai. CloudShell reported that AWS account verification is still in progress. The S3 browser upload did not accept a local file because Edge blocked the extension's file chooser access. The retry uploaded the artifacts in Edge. AWS rejected CloudFront because account verification is pending. The warmwait-demo-regional stack deployed in Mumbai with FrontendDelivery=regional. A separate regional API Gateway and static Lambda serve the frontend from private S3. The operations API, DynamoDB, Cognito, EventBridge, and CloudWatch are live. The original warmwait-demo stack is in ROLLBACK_FAILED with a nonempty staging frontend bucket. Keep the active regional stack distinct if cleaning up the failed stack.

[Live site](https://q56jcp8pfc.execute-api.ap-south-1.amazonaws.com) · [API health](https://h2bg0ke63h.execute-api.ap-south-1.amazonaws.com/health)
