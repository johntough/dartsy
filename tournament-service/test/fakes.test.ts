import { boardRepositoryContract } from './board-repository-contract';
import { FakeBoardRepository, FakeTournamentRepository } from './fakes';
import { tournamentRepositoryContract } from './tournament-repository-contract';

// The fakes the unit tests use must behave like the DynamoDB repositories, which run the same contract in its
// integration tests.
tournamentRepositoryContract('in-memory fake', async () => new FakeTournamentRepository());

boardRepositoryContract('in-memory fake', async () => {
  const tournaments = new FakeTournamentRepository();
  return { tournaments, boards: new FakeBoardRepository(tournaments) };
});
