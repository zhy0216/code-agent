import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { mastra } from '../src/mastra/index';
import { mergeWorkflow } from '../src/mastra/workflows/merge-workflow';
import { mergeAgent } from '../src/mastra/agents/merge-agent';

describe('Mastra Integration Tests', () => {
  beforeAll(async () => {
    // Initialize Mastra if needed
  });

  afterAll(async () => {
    // Cleanup if needed
  });

  describe('Mastra configuration', () => {
    it('should have the merge workflow registered', () => {
      const workflows = mastra.getWorkflows();
      expect(workflows).toBeDefined();
      expect(workflows.mergeWorkflow).toBeDefined();
    });

    it('should have the merge agent registered', () => {
      const agents = mastra.getAgents();
      expect(agents).toBeDefined();
      expect(agents.mergeAgent).toBeDefined();
    });

    it('should have proper storage configuration', () => {
      expect(mastra.storage).toBeDefined();
    });
  });

  describe('Workflow execution through Mastra', () => {
    it('should be able to access the workflow through Mastra', () => {
      const workflows = mastra.getWorkflows();
      const workflow = workflows.mergeWorkflow;
      expect(workflow).toBeDefined();
      expect(workflow.id).toBe('merge-conflict-resolution');
    });

    it('should validate workflow input through Mastra', () => {
      const workflows = mastra.getWorkflows();
      const workflow = workflows.mergeWorkflow;
      const validInput = { prNumber: '123' };
      
      expect(() => workflow.inputSchema.parse(validInput)).not.toThrow();
    });
  });

  describe('Agent integration', () => {
    it('should have merge agent properly configured', () => {
      const agents = mastra.getAgents();
      const agent = agents.mergeAgent;
      expect(agent).toBeDefined();
      expect(agent.name).toBe('Git Merge Resolver Agent');
    });
  });

  describe('Direct imports', () => {
    it('should be able to import workflow directly', () => {
      expect(mergeWorkflow).toBeDefined();
      expect(mergeWorkflow.id).toBe('merge-conflict-resolution');
    });

    it('should be able to import agent directly', () => {
      expect(mergeAgent).toBeDefined();
      expect(mergeAgent.name).toBe('Git Merge Resolver Agent');
    });
  });
});
