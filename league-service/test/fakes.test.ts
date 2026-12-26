import { FakeLeagueRepository } from './fakes';
import { leagueRepositoryContract } from './league-repository-contract';

leagueRepositoryContract('fake', async () => new FakeLeagueRepository());
