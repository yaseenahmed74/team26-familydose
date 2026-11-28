// Reminder events on SNS (owner: Yazeed Aly). Used on the Floci/AWS deployment.
//
// Every time the Reminder & Adherence service creates a notification (dose reminder, refill alert,
// invite email), it also publishes a small event to the SNS topic in REMINDER_TOPIC_ARN.
// The SQS queue "familydose-reminder-queue" is subscribed to that topic, so every event is kept
// in the queue until something reads it (fan-out: more subscribers can be added later, for
// example SMS or a mobile push service, without changing this code).
//
// When REMINDER_TOPIC_ARN is not set (on your PC or on Vercel) nothing is published.
// The message has no email address or medicine details, only ids, the type and the result.
const { SNSClient, PublishCommand } = require('@aws-sdk/client-sns');

const TOPIC_ARN = process.env.REMINDER_TOPIC_ARN;
const sns = TOPIC_ARN ? new SNSClient({}) : null;

async function publish(notification, delivered) {
  if (!sns) return;
  const event = {
    type: notification.type,
    notificationId: notification.id,
    doseLogId: notification.dose_log_id,
    medicationId: notification.medication_id,
    status: delivered ? 'sent' : 'not sent',
    createdAt: new Date().toISOString()
  };
  try {
    await sns.send(new PublishCommand({
      TopicArn: TOPIC_ARN,
      Subject: `FamilyDose ${notification.type}`,
      Message: JSON.stringify(event),
      MessageAttributes: { type: { DataType: 'String', StringValue: String(notification.type) } }
    }));
  } catch (error) {
    // Publishing is extra: a problem here must never stop the reminder itself.
    console.error(JSON.stringify({ reminderEvents: 'publish failed', reason: error.message }));
  }
}

module.exports = { publish };
