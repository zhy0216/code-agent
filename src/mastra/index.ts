
import { Mastra } from '@mastra/core/mastra';
import { PinoLogger } from '@mastra/loggers';
import { LibSQLStore } from '@mastra/libsql';
import { mergeWorkflow } from './workflows/merge-workflow';
import { mergeAgent } from './agents/merge-agent';
import { codeAgent } from './agents/code-agent';

export const mastra = new Mastra({
  workflows: { 
    mergeWorkflow,
  },
  agents: { 
    mergeAgent,
    codeAgent,
  },
  storage: new LibSQLStore({
    // stores telemetry, evals, ... into memory storage, if it needs to persist, change to file:../mastra.db
    url: ":memory:",
  }),
  logger: new PinoLogger({
    name: 'Mastra',
    level: 'info',
  }),
});
