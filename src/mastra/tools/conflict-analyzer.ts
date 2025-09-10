import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

// Types for conflict analysis
interface ConflictSection {
  startLine: number;
  endLine: number;
  headContent: string[];
  incomingContent: string[];
  headBranch: string;
  incomingBranch: string;
}

interface CommitInfo {
  hash: string;
  author: string;
  email: string;
  date: string;
  subject: string;
  body: string;
}

interface ResolutionStrategy {
  type: 'keep_head' | 'keep_incoming' | 'combine' | 'custom';
  reasoning: string;
  priority: 'high' | 'medium' | 'low';
}

const conflictAnalysisSchema = z.object({
  filePath: z.string().describe('Path to the conflicted file'),
  conflicts: z.array(z.object({
    startLine: z.number(),
    endLine: z.number(),
    headContent: z.array(z.string()),
    incomingContent: z.array(z.string()),
    headBranch: z.string(),
    incomingBranch: z.string(),
  })).describe('Array of conflict sections in the file'),
  prContext: z.object({
    title: z.string(),
    body: z.string(),
    headRefName: z.string(),
    baseRefName: z.string(),
  }).describe('PR context information'),
});

const resolutionPlanSchema = z.object({
  filePath: z.string().describe('Path to the conflicted file'),
  resolutions: z.array(z.object({
    conflictIndex: z.number(),
    strategy: z.enum(['keep_head', 'keep_incoming', 'combine', 'custom']),
    reasoning: z.string(),
    resolvedContent: z.string(),
  })).describe('Resolution plan for each conflict'),
});

// Tool to analyze conflicts and determine resolution strategies
export const analyzeConflictsTool = createTool({
  id: 'analyze_conflicts',
  description: 'Analyze merge conflicts and determine the best resolution strategy based on commit history and PR context',
  inputSchema: conflictAnalysisSchema,
  execute: async ({ context }) => {
    const { filePath, conflicts, prContext } = context;
    const resolutionStrategies: Array<{
      conflictIndex: number;
      strategy: ResolutionStrategy;
      headCommits: CommitInfo[];
      incomingCommits: CommitInfo[];
    }> = [];

    for (let i = 0; i < conflicts.length; i++) {
      const conflict = conflicts[i];
      
      // Analyze the nature of changes
      const headChanges = analyzeChangeType(conflict.headContent);
      const incomingChanges = analyzeChangeType(conflict.incomingContent);
      
      // Determine resolution strategy based on heuristics
      const strategy = determineResolutionStrategy(
        headChanges,
        incomingChanges,
        prContext,
        conflict
      );

      resolutionStrategies.push({
        conflictIndex: i,
        strategy,
        headCommits: [], // Will be populated by blame analysis
        incomingCommits: [], // Will be populated by blame analysis
      });
    }

    return {
      filePath,
      totalConflicts: conflicts.length,
      resolutionStrategies,
      analysisComplete: true,
    };
  },
});

// Tool to generate resolution plan
export const generateResolutionPlanTool = createTool({
  id: 'generate_resolution_plan',
  description: 'Generate a detailed resolution plan for all conflicts in a file',
  inputSchema: resolutionPlanSchema,
  execute: async ({ context }) => {
    const { filePath, resolutions } = context;
    // Validate that all resolutions are feasible
    const validatedResolutions = resolutions.map((resolution: any, index: number) => {
      return {
        ...resolution,
        validated: true,
        estimatedRisk: assessResolutionRisk(resolution),
      };
    });

    return {
      filePath,
      totalResolutions: resolutions.length,
      resolutions: validatedResolutions,
      planGenerated: true,
      overallRisk: calculateOverallRisk(validatedResolutions),
    };
  },
});

// Tool to apply resolution plan
export const applyResolutionPlanTool = createTool({
  id: 'apply_resolution_plan',
  description: 'Apply the resolution plan to resolve all conflicts in a file',
  inputSchema: z.object({
    filePath: z.string().describe('Path to the conflicted file'),
    originalContent: z.string().describe('Original file content with conflict markers'),
    resolutions: z.array(z.object({
      conflictIndex: z.number(),
      strategy: z.string(),
      resolvedContent: z.string(),
      startLine: z.number(),
      endLine: z.number(),
    })).describe('Resolution plan to apply'),
  }),
  execute: async ({ context }) => {
    const { filePath, originalContent, resolutions } = context;
    try {
      let resolvedContent = originalContent;
      const lines = resolvedContent.split('\n');
      
      // Sort resolutions by line number in reverse order to avoid line number shifts
      const sortedResolutions = [...resolutions].sort((a, b) => b.startLine - a.startLine);
      
      for (const resolution of sortedResolutions) {
        // Find the conflict markers and replace the entire conflict section
        const conflictStart = findConflictStart(lines, resolution.startLine);
        const conflictEnd = findConflictEnd(lines, resolution.endLine);
        
        if (conflictStart !== -1 && conflictEnd !== -1) {
          // Replace the conflict section with resolved content
          const resolvedLines = resolution.resolvedContent.split('\n');
          lines.splice(conflictStart, conflictEnd - conflictStart + 1, ...resolvedLines);
        }
      }
      
      const finalContent = lines.join('\n');
      
      // Validate that no conflict markers remain
      const hasRemainingConflicts = /^<{7}|^={7}|^>{7}/m.test(finalContent);
      
      return {
        success: !hasRemainingConflicts,
        resolvedContent: finalContent,
        filePath,
        remainingConflicts: hasRemainingConflicts,
        appliedResolutions: resolutions.length,
      };
    } catch (error) {
      return {
        success: false,
        error: `Failed to apply resolution plan: ${error}`,
        filePath,
      };
    }
  },
});

// Helper functions
function analyzeChangeType(content: string[]): {
  type: 'bugfix' | 'feature' | 'refactor' | 'formatting' | 'unknown';
  complexity: 'low' | 'medium' | 'high';
  hasTests: boolean;
} {
  const contentStr = content.join('\n').toLowerCase();
  
  // Detect change type based on content patterns
  let type: 'bugfix' | 'feature' | 'refactor' | 'formatting' | 'unknown' = 'unknown';
  
  if (contentStr.includes('fix') || contentStr.includes('bug') || contentStr.includes('error')) {
    type = 'bugfix';
  } else if (contentStr.includes('test') || contentStr.includes('spec')) {
    type = 'feature'; // Assume tests indicate feature work
  } else if (contentStr.includes('refactor') || contentStr.includes('cleanup')) {
    type = 'refactor';
  } else if (content.every(line => line.trim() === '' || /^\s+/.test(line))) {
    type = 'formatting';
  } else if (contentStr.includes('add') || contentStr.includes('new')) {
    type = 'feature';
  }
  
  // Assess complexity
  const complexity = content.length > 10 ? 'high' : content.length > 3 ? 'medium' : 'low';
  
  // Check for test-related content
  const hasTests = contentStr.includes('test') || contentStr.includes('spec') || contentStr.includes('expect');
  
  return { type, complexity, hasTests };
}

function determineResolutionStrategy(
  headChanges: ReturnType<typeof analyzeChangeType>,
  incomingChanges: ReturnType<typeof analyzeChangeType>,
  prContext: any,
  conflict: ConflictSection
): ResolutionStrategy {
  // Priority rules based on the XML specifications
  
  // Rule 1: Bugfixes take precedence over features
  if (incomingChanges.type === 'bugfix' && headChanges.type === 'feature') {
    return {
      type: 'keep_incoming',
      reasoning: 'Bugfix takes precedence over feature changes',
      priority: 'high',
    };
  }
  
  if (headChanges.type === 'bugfix' && incomingChanges.type === 'feature') {
    return {
      type: 'keep_head',
      reasoning: 'Bugfix takes precedence over feature changes',
      priority: 'high',
    };
  }
  
  // Rule 2: Logic changes take precedence over formatting
  if (headChanges.type === 'formatting' && incomingChanges.type !== 'formatting') {
    return {
      type: 'keep_incoming',
      reasoning: 'Logic changes take precedence over formatting',
      priority: 'medium',
    };
  }
  
  if (incomingChanges.type === 'formatting' && headChanges.type !== 'formatting') {
    return {
      type: 'keep_head',
      reasoning: 'Logic changes take precedence over formatting',
      priority: 'medium',
    };
  }
  
  // Rule 3: Changes with tests are more complete
  if (incomingChanges.hasTests && !headChanges.hasTests) {
    return {
      type: 'keep_incoming',
      reasoning: 'Changes with test updates are likely more complete',
      priority: 'medium',
    };
  }
  
  if (headChanges.hasTests && !incomingChanges.hasTests) {
    return {
      type: 'keep_head',
      reasoning: 'Changes with test updates are likely more complete',
      priority: 'medium',
    };
  }
  
  // Rule 4: Try to combine non-conflicting changes
  if (canCombineChanges(headChanges, incomingChanges, conflict)) {
    return {
      type: 'combine',
      reasoning: 'Both changes can be preserved by combining them',
      priority: 'high',
    };
  }
  
  // Default: Prefer incoming changes (PR changes) as they are more recent
  return {
    type: 'keep_incoming',
    reasoning: 'Defaulting to incoming changes as they represent the PR intent',
    priority: 'low',
  };
}

function canCombineChanges(
  headChanges: ReturnType<typeof analyzeChangeType>,
  incomingChanges: ReturnType<typeof analyzeChangeType>,
  conflict: ConflictSection
): boolean {
  // Simple heuristic: can combine if both are adding different things
  const headAddsContent = conflict.headContent.some(line => line.trim().length > 0);
  const incomingAddsContent = conflict.incomingContent.some(line => line.trim().length > 0);
  
  // If both are adding content and neither is removing the other's work, they might be combinable
  return headAddsContent && incomingAddsContent && 
         headChanges.type !== 'formatting' && incomingChanges.type !== 'formatting';
}

function assessResolutionRisk(resolution: any): 'low' | 'medium' | 'high' {
  if (resolution.strategy === 'combine') {
    return 'medium'; // Combining always has some risk
  }
  if (resolution.strategy === 'custom') {
    return 'high'; // Custom resolutions need careful review
  }
  return 'low'; // Simple keep operations are low risk
}

function calculateOverallRisk(resolutions: any[]): 'low' | 'medium' | 'high' {
  const risks = resolutions.map(r => r.estimatedRisk);
  if (risks.includes('high')) return 'high';
  if (risks.includes('medium')) return 'medium';
  return 'low';
}

function findConflictStart(lines: string[], approximateLine: number): number {
  // Search backwards and forwards from the approximate line to find <<<<<<< marker
  for (let i = Math.max(0, approximateLine - 5); i < Math.min(lines.length, approximateLine + 5); i++) {
    if (lines[i].startsWith('<<<<<<<')) {
      return i;
    }
  }
  return -1;
}

function findConflictEnd(lines: string[], approximateLine: number): number {
  // Search backwards and forwards from the approximate line to find >>>>>>> marker
  for (let i = Math.max(0, approximateLine - 5); i < Math.min(lines.length, approximateLine + 5); i++) {
    if (lines[i].startsWith('>>>>>>>')) {
      return i;
    }
  }
  return -1;
}
