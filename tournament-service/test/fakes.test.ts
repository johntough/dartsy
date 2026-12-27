import { boardRepositoryContract } from './board-repository-contract';
import { FakeBoardRepository, FakeTournamentRepository } from './fakes';
import { tournamentRepositoryContract } from './tournament-repository-contract';

// The fakes the unit tests use must behave like the DynamoDB repositories, which run the same contract in its
// integration tests.
tournamentRepositoryContract('in-memory fake', async () => {
  const repository = new FakeTournamentRepository();
  return { repository, addCode: async (codeHash, code) => repository.codes.set(codeHash, code) };
});

boardRepositoryContract('in-memory fake', async () => {
  const tournaments = new FakeTournamentRepository();
  return { tournaments, addTournament: async (tournament) => tournaments.store(tournament), boards: new FakeBoardRepository(tournaments) };
});
