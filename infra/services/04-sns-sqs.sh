#!/usr/bin/env bash
set -euo pipefail
# [4/10] SNS + SQS: reminder events (owner: Yazeed Aly)
# The Reminder & Adherence service publishes one event per reminder/refill alert to the SNS topic.
# The SQS queue is subscribed to the topic and keeps every event until it is read.
source "$(dirname "${BASH_SOURCE[0]}")/_lib.sh"

echo "=== [4/10] SNS ${TOPIC_NAME} -> SQS ${QUEUE_NAME} ==="
ok awsl sns create-topic --name "$TOPIC_NAME"
ok awsl sqs create-queue --queue-name "$QUEUE_NAME" --attributes MessageRetentionPeriod=345600
QUEUE_URL=$(awsl sqs get-queue-url --queue-name "$QUEUE_NAME" --query QueueUrl --output text)
QUEUE_ARN=$(awsl sqs get-queue-attributes --queue-url "$QUEUE_URL" --attribute-names QueueArn \
  --query Attributes.QueueArn --output text)

# Subscribe the queue only once
if ! awsl sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN" --query "Subscriptions[].Endpoint" \
     --output text | grep -q "$QUEUE_ARN"; then
  awsl sns subscribe --topic-arn "$TOPIC_ARN" --protocol sqs --notification-endpoint "$QUEUE_ARN" \
    --attributes RawMessageDelivery=true > /dev/null
fi
echo "[4/10] done: topic + queue + subscription"
