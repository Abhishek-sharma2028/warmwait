# Engineering decisions and interview walkthrough

**Why serverless?** Check-in traffic is bursty. HTTP API handles request delivery and rate limits. Lambda runs short stateless operations, DynamoDB persists state, EventBridge reconciles time-dependent work, and CloudWatch retains redacted logs. SAM defines the whole deployable unit. S3 and CloudFront provide HTTPS without an application server for static files.

**Why DynamoDB?** The demo needs consistent, retriable mutations across separate patient sessions and staff sessions. The facility partition supports bounded keyed queries, and a condition on the single revision identifies a committed snapshot. The actual transaction writes the revision, tokens and audit changes. There is no eviction race where one transaction can reserve a seat and another independently overwrite the allocation. This trades peak write throughput for simple data integrity.

**How scheduling works.** Sort active patients by staff priority, creation time and stable token number. The minimum heap chooses the next free doctor lane in the department. A delayed patient becomes eligible at the release time. If all releases are in the future, advance the lane to the earliest eligible time. The algorithm preserves an ongoing consultation. In live operations, staff can call the first eligible on-site visitor or record an override. There is FIFO within a staff priority class and no automated promotion across clinical classes. Sustained higher-priority traffic can still delay a standard token, a trade-off staff oversee.

With P queued tokens and D doctors, the patient sort is O(P log P), lane operations are O(P log D), and the release-time search is O(P²) in the worst case because it scans the remaining queue. Storage is O(P + D). The 48-token operational cap keeps this part small. A second heap keyed by release time and an eligible priority queue would remove the linear selection cost at larger scale.

**How estimates work.** Up to 20 retained duration samples are sorted newest-first. Estimate uses an exponentially weighted mean and spread with coefficient 0.8 per sample age. An individual doctor uses their history once they have three samples. Earlier predictions use department history or the configured fallback. Remaining service time and uncertainty accumulate along each lane. Positive minimums prevent zero-duration artifacts. None of these ranges are calibrated confidence intervals.

**How seating works.** An eligible group fits one zone and consumes its requested number of seats. One accessible seat is mandatory if requested. Among feasible zones choose the one using the fewest accessible seats, then tie-break by deterministic seat ID. Groups without an alternative get stronger preference in winter. Accessible needs and time waiting influence the ordering without changing consultation priority. Staff can pick a specific eligible group or accept the highest-ranked feasible group. Existing holds are preserved.

**What happens during a disruption?** A doctor marked unavailable stops taking new calls. An in-progress consultation can complete. A called patient can be safely rescheduled. Recalculate the compatible queue and persist notices. If all doctors are unavailable, the estimate pauses. If weather data is stale, staff can force a winter policy. A scheduled pass handles missed calls, expired reservations and return reminders. Request retries revalidate the same state rules.

**How we measure impact.** The lab controls one seeded workload. Each policy sees the same capacity and disruptions. It records outdoor person-minutes, waiting times, throughput, idle time, utilization, missed turns, prediction error and FIFO inversions. In some scenarios the virtual baseline achieves fewer outdoor minutes because it keeps people remote longer. WarmWait's conservative buffer can return people earlier. Inspect missed turns and throughput alongside the headline metric.

## Walkthrough

1. Check in with a synthetic alias. Show that the returned display number differs from the secret used for subsequent requests.
2. Show the same token on the staff side. Explain that seat changes and the queue update commit through the same DynamoDB revision.
3. Disable the single Orthopaedics doctor. Refresh the patient session through polling and explain the paused estimate.
4. Complete the consultation and reuse the freed seat. Show measured weather state and status updates.
5. Run a seed in the simulation. Discuss one case where WarmWait improves on the physical queue and one where the conventional virtual baseline has a lower outdoor total.
