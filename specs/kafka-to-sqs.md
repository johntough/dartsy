Help me migrate the `match-complete` event flow from Kafka to an SQS FIFO queue (`match-completion-queue.fifo` with DLQ `match-completion-queue-dlq.fifo`) between `match-engine` (producer) and `match-completion-service` (consumer), using ElasticMQ locally via Docker Compose.

As there's only a single topic I want to remove kafka completely and have it replaced with SQS.

First, inspect `match-engine`, `match-completion-service`, and `docker-compose*.yml`, and explain your plan and any assumptions or trade-offs before modifying any code. Once I confirm the plan, implement the changes, add sensible unit tests, and run the test suite to verify.