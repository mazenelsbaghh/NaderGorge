# Bounded N-1 startup readiness

The Admin WhatsApp/teacher archive release built and distributed successfully, but its isolated migration gate stopped at N-1 readiness: the previous backend did not accept connections on port 5245 within the existing attempt window. Docker recorded exit 137 when the probe was cleaned up; the kernel log in that window contained no OOM report. Production migration and rollout did not start. Startup latency is a suspected cause, not a proven application regression.

The probe now waits against a 300-second elapsed deadline, stops immediately if Docker reports an exited/dead/removing container, and requires an actual HTTP 2xx response. Being alive never passes the gate. Failure output includes status/exit/OOM metadata, and repeated identical curl lines are collapsed so useful diagnostics remain visible. The encrypted backup, isolated restore, target migration, financial/data integrity checks, N-1 readiness requirement and cleanup remain mandatory.

Real Bash tests exercise delayed HTTP success, early process exit, bounded timeout while the process remains alive and rejection of HTTP redirects. The full gate must be rerun and pass before deployment. Only the exact reviewed root producer is synchronized through the existing hash-verified release-tool installer; no other root tools, services, secrets or schedules are changed.

The direct probe sends `X-Forwarded-Proto: https`, matching the trusted gateway scheme. Production redirects plain HTTP, so an HTTP redirect is not accepted as readiness. A real local HTTP fixture verifies the forwarded header and 2xx response without starting the application or contacting WhatsApp.
