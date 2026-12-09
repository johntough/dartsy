import { FakeUserRepository } from './support/fake-user-repository';
import { userRepositoryContract } from './support/user-repository-contract';

// The fake the unit tests use must behave like DynamoDbUserRepository, which runs the same contract in
// user-repository.integration.test.ts.
userRepositoryContract('in-memory fake', async () => {
  const repository = new FakeUserRepository();
  return {
    repository,
    seed: async ({ idpSubject, lifetimeStats, version, lastAppliedMatchId }) => {
      repository.users.set(idpSubject, { idpSubject, lifetimeStats, version, lastAppliedMatchId });
    },
  };
});
