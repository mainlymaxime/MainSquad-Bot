import { runTest } from '../../../commands/test/test.js';
export default {
  name: 'mainsquad_test',
  async execute(interaction, client, args = []) {
    return runTest(interaction, client, args[0]);
  },
};
