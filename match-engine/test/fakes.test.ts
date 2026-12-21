import { bobs27HistoryRepositoryContract } from './bobs-27-history-repository-contract';
import { cricketHistoryRepositoryContract } from './cricket-history-repository-contract';
import { finish121HistoryRepositoryContract } from './finish-121-history-repository-contract';
import {
  FakeBobs27HistoryRepository,
  FakeCricketHistoryRepository,
  FakeFinish121HistoryRepository,
  FakeMatchHistoryRepository,
  FakeMatchRepository,
  FakeRoundTheBoardHistoryRepository,
  FakeUserRepository,
} from './fakes';
import { matchHistoryRepositoryContract } from './match-history-repository-contract';
import { matchRepositoryContract } from './match-repository-contract';
import { roundTheBoardHistoryRepositoryContract } from './round-the-board-history-repository-contract';
import { userRepositoryContract } from './user-repository-contract';

// The fakes the unit tests use must behave like the DynamoDB repositories, which run the same contracts in their
// integration tests.

matchRepositoryContract('in-memory fake', async () => new FakeMatchRepository());

matchHistoryRepositoryContract('in-memory fake', async () => {
  const repository = new FakeMatchHistoryRepository();
  return { repository, seed: (item) => repository.seed(item) };
});

roundTheBoardHistoryRepositoryContract('in-memory fake', async () => {
  const repository = new FakeRoundTheBoardHistoryRepository();
  return { repository, seed: (item) => repository.seed(item) };
});

bobs27HistoryRepositoryContract('in-memory fake', async () => {
  const repository = new FakeBobs27HistoryRepository();
  return { repository, seed: (item) => repository.seed(item) };
});

finish121HistoryRepositoryContract('in-memory fake', async () => {
  const repository = new FakeFinish121HistoryRepository();
  return { repository, seed: (item) => repository.seed(item) };
});

cricketHistoryRepositoryContract('in-memory fake', async () => {
  const repository = new FakeCricketHistoryRepository();
  return { repository, seed: (item) => repository.seed(item) };
});

userRepositoryContract('in-memory fake', async () => {
  const repository = new FakeUserRepository();
  return {
    repository,
    seed: async (user) => {
      repository.users.set(user.idpSubject, structuredClone(user));
    },
  };
});
