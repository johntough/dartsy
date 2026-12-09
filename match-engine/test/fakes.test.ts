import { FakeMatchRepository, FakeUserRepository } from './fakes';
import { matchRepositoryContract } from './match-repository-contract';
import { userRepositoryContract } from './user-repository-contract';

// The fakes the unit tests use must behave like the DynamoDB repositories, which run the same contracts in their
// integration tests.

matchRepositoryContract('in-memory fake', async () => new FakeMatchRepository());

userRepositoryContract('in-memory fake', async () => {
  const repository = new FakeUserRepository();
  return {
    repository,
    seed: async (user) => {
      repository.users.set(user.idpSubject, structuredClone(user));
    },
  };
});
