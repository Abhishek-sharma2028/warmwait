#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

: "${WARMWAIT_EXPECTED_ACCOUNT:?Set WARMWAIT_EXPECTED_ACCOUNT to the authorized 12-digit AWS account ID}"
region="${WARMWAIT_REGION:-ap-south-1}"
stack="${WARMWAIT_STACK:-warmwait-demo}"
environment="${WARMWAIT_ENVIRONMENT:-demo}"
weather="${WARMWAIT_WEATHER:-open-meteo}"
delivery="${WARMWAIT_FRONTEND_DELIVERY:-cloudfront}"
for command in aws sam node npm curl; do
  command -v "$command" >/dev/null || { printf 'Missing prerequisite %s\n' "$command"; exit 1; }
done
node -e 'if (+process.versions.node.split(".")[0] < 24) process.exit(1)'
account="$(aws sts get-caller-identity --query Account --output text --region "$region")"
[[ "$account" == "$WARMWAIT_EXPECTED_ACCOUNT" ]] || { printf 'AWS account does not match the authorized account.\n'; exit 1; }
printf 'Deploying %s to %s\n' "$stack" "$region"

npm ci --no-audit --no-fund
npm run typecheck
npm run build:api
sam validate --template-file infrastructure/template.yaml --region "$region" --lint
sam deploy --template-file infrastructure/template.yaml --stack-name "$stack" --region "$region" \
  --resolve-s3 --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
  --parameter-overrides "EnvironmentName=$environment" "WeatherProvider=$weather" "FrontendDelivery=$delivery"
output() {
  aws cloudformation describe-stacks --stack-name "$stack" --region "$region" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}
export VITE_API_URL="$(output ApiUrl)"
export VITE_COGNITO_DOMAIN="$(output CognitoDomain)"
export VITE_COGNITO_CLIENT_ID="$(output CognitoClientId)"
export TABLE_NAME="$(output OperationsTableName)"
export AWS_REGION="$region"
frontend="$(output FrontendUrl)"
bucket="$(output FrontendBucketName)"
SEED_CLOUD=1 npm run seed
# Build with the CloudFormation outputs
npx --no-install vite build
aws s3 sync dist/web "s3://$bucket" --exclude index.html --exclude sw.js --region "$region"
aws s3 cp dist/web/index.html "s3://$bucket/index.html" --cache-control no-cache --content-type text/html --region "$region"
aws s3 cp dist/web/sw.js "s3://$bucket/sw.js" --cache-control no-cache --content-type text/javascript --region "$region"
if [[ "$delivery" == cloudfront ]]; then
  aws cloudfront create-invalidation --distribution-id "$(output DistributionId)" --paths '/*' --query Invalidation.Id --output text >/dev/null
fi
printf 'Frontend %s\nAPI %s\nCognito pool %s\n' "$frontend" "$VITE_API_URL" "$(output CognitoUserPoolId)"
FRONTEND_URL="$frontend" API_URL="$VITE_API_URL" node scripts/smoke.mjs
