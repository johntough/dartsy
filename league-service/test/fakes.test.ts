import { FakeLeagueRepository } from './fakes';
import { leagueRepositoryContract } from './league-repository-contract';

leagueRepositoryContract('fake', async () => {
  const repository = new FakeLeagueRepository();
  return { repository, addCode: async (codeHash, code) => repository.codes.set(codeHash, code) };
});
