import type {
  ApplicationActivity,
  JobApplication,
  Status,
} from '../application';

export function statusChangeBlock(
  record: JobApplication,
  activities: ApplicationActivity[],
  receivedAt: string | undefined,
  status?: Status,
) {
  if (!status || status === record.status) return undefined;
  if (!receivedAt)
    return 'A received date is required before changing an application status. You can record the message in history instead.';
  const received = Date.parse(receivedAt);
  if (
    record.dateApplied &&
    received < Date.parse(record.dateApplied + 'T00:00:00Z')
  ) {
    return 'This message predates the recorded application date. Record it in history without changing status.';
  }
  const statusEvents = activities.filter(
    (event) =>
      event.newStatus &&
      (event.newStatus !== event.previousStatus ||
        (event.source === 'email' && event.emailReceivedAt)),
  );
  const baseline = statusEvents.length
    ? Math.max(
        ...statusEvents.map((event) =>
          !event.previousStatus &&
          event.newStatus === 'Applied' &&
          record.dateApplied &&
          event.source !== 'email'
            ? Date.parse(record.dateApplied + 'T00:00:00Z')
            : Date.parse(event.emailReceivedAt ?? event.timestamp),
        ),
      )
    : Date.parse(record.updatedAt);
  if (received < baseline)
    return 'This email is older than the latest recorded application status. Record it in history without changing status.';
  if (received === baseline)
    return 'This email has the same timestamp as the latest recorded application status. Record it in history without changing status.';
  return undefined;
}
