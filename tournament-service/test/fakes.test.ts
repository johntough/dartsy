import { FakeTournamentRepository } from './fakes';
import { tournamentRepositoryContract } from './tournament-repository-contract';

// The fake the unit tests use must behave like the DynamoDB repository, which runs the same contract in its
// integration tests.
tournamentRepositoryContract('in-memory fake', async () => new FakeTournamentRepository());
