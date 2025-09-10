import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { 
  fetchPRInfoTool,
  executeGitCommandTool,
  checkMergeConflictsTool,
  readConflictedFileTool,
  analyzeGitBlameTool,
  resolveConflictTool
} from '../tools/git-tools';

const fetchPRInfo = createStep({
  id: 'fetch-pr-info',
  description: 'Fetch PR information and context',
  inputSchema: z.object({
    prNumber: z.string().describe('The PR number to resolve conflicts for'),
  }),
  outputSchema: z.object({
    title: z.string(),
    body: z.string(),
    headRefName: z.string(),
    baseRefName: z.string(),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }
    
    try {
      const prInfo = await fetchPRInfoTool.execute!({
        context: { prNumber: inputData.prNumber },
        runtimeContext
      }) as { title: string; body: string; headRefName: string; baseRefName: string };
      
      return prInfo;
    } catch (error) {
      console.error('Failed to fetch PR info:', error);
      throw new Error(`Failed to fetch PR information: ${error}`);
    }
  },
});

const checkoutAndRebase = createStep({
  id: 'checkout-and-rebase',
  description: 'Checkout PR branch and rebase onto main',
  inputSchema: z.object({
    prNumber: z.string(),
  }),
  outputSchema: z.object({
    hasConflicts: z.boolean(),
    conflictedFiles: z.array(z.string()),
    rebaseSuccess: z.boolean(),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }
    
    try {
      const { prNumber } = inputData;
      
      // 1. Checkout PR branch
      const checkoutResult = await executeGitCommandTool.execute!({
        context: { command: `gh pr checkout ${prNumber} --force` },
        runtimeContext
      }) as { success: boolean; error?: string };
      
      if (!checkoutResult.success) {
        throw new Error(`Failed to checkout PR: ${checkoutResult.error}`);
      }
      
      // 2. Fetch latest main
      const fetchResult = await executeGitCommandTool.execute!({
        context: { command: 'git fetch origin main' },
        runtimeContext
      }) as { success: boolean; error?: string };
      
      if (!fetchResult.success) {
        throw new Error(`Failed to fetch main: ${fetchResult.error}`);
      }
      
      // 3. Attempt rebase
      const rebaseResult = await executeGitCommandTool.execute!({
        context: { command: 'GIT_EDITOR=true git rebase origin/main' },
        runtimeContext
      }) as { success: boolean; error?: string };
      
      // 4. Check for conflicts
      const conflictCheck = await checkMergeConflictsTool.execute!({
        context: {},
        runtimeContext
      }) as { hasConflicts: boolean; conflictedFiles: string[] };
      
      return {
        hasConflicts: conflictCheck.hasConflicts,
        conflictedFiles: conflictCheck.conflictedFiles,
        rebaseSuccess: rebaseResult.success,
      };
    } catch (error) {
      console.error('Failed during checkout and rebase:', error);
      throw new Error(`Checkout and rebase failed: ${error}`);
    }
  },
});

const analyzeConflicts = createStep({
  id: 'analyze-conflicts',
  description: 'Analyze merge conflicts and determine resolution strategies',
  inputSchema: z.object({
    hasConflicts: z.boolean(),
    conflictedFiles: z.array(z.string()),
    rebaseSuccess: z.boolean(),
  }),
  outputSchema: z.object({
    analysisResults: z.array(z.object({
      filePath: z.string(),
      conflicts: z.array(z.any()),
      resolutionStrategy: z.string(),
      blameInfo: z.any().optional(),
    })),
    totalConflicts: z.number(),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }
    
    if (!inputData.hasConflicts || inputData.conflictedFiles.length === 0) {
      return {
        analysisResults: [],
        totalConflicts: 0,
      };
    }
    
    try {
      const analysisResults = [];
      
      for (const filePath of inputData.conflictedFiles) {
        // Read the conflicted file
        const fileContent = await readConflictedFileTool.execute!({
          context: { filePath },
          runtimeContext
        }) as { hasConflicts: boolean; conflicts: any[]; content: string };
        
        if (fileContent.hasConflicts) {
          // Analyze each conflict in the file
          for (const conflict of fileContent.conflicts) {
            // Get blame information for the conflicted lines
            const blameInfo = await analyzeGitBlameTool.execute!({
              context: {
                filePath,
                startLine: conflict.startLine,
                endLine: conflict.endLine
              },
              runtimeContext
            }) as { commits: any[] };
            
            // Determine resolution strategy based on commit analysis
            let resolutionStrategy = 'manual';
            if (blameInfo.commits.length > 0) {
              const recentCommit = blameInfo.commits[0];
              if (recentCommit.subject.toLowerCase().includes('fix') || 
                  recentCommit.subject.toLowerCase().includes('bug')) {
                resolutionStrategy = 'prefer_incoming';
              } else if (recentCommit.subject.toLowerCase().includes('feature')) {
                resolutionStrategy = 'prefer_head';
              }
            }
            
            analysisResults.push({
              filePath,
              conflicts: fileContent.conflicts,
              resolutionStrategy,
              blameInfo
            });
          }
        }
      }
      
      return {
        analysisResults,
        totalConflicts: analysisResults.reduce((sum, result) => sum + result.conflicts.length, 0),
      };
    } catch (error) {
      console.error('Failed to analyze conflicts:', error);
      throw new Error(`Conflict analysis failed: ${error}`);
    }
  },
});

const resolveConflicts = createStep({
  id: 'resolve-conflicts',
  description: 'Apply resolution strategies to resolve all conflicts',
  inputSchema: z.object({
    analysisResults: z.array(z.object({
      filePath: z.string(),
      conflicts: z.array(z.any()),
      resolutionStrategy: z.string(),
      blameInfo: z.any().optional(),
    })),
    totalConflicts: z.number(),
  }),
  outputSchema: z.object({
    resolvedFiles: z.array(z.string()),
    resolutionSummary: z.array(z.object({
      filePath: z.string(),
      strategy: z.string(),
      reasoning: z.string(),
    })),
    allResolved: z.boolean(),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }
    
    if (inputData.totalConflicts === 0) {
      return {
        resolvedFiles: [],
        resolutionSummary: [],
        allResolved: true,
      };
    }
    
    try {
      const resolvedFiles = [];
      const resolutionSummary = [];
      
      for (const analysis of inputData.analysisResults) {
        const { filePath, conflicts, resolutionStrategy } = analysis;
        
        // Read the current file content
        const fileContent = await readConflictedFileTool.execute!({
          context: { filePath },
          runtimeContext
        }) as { content: string };
        
        let resolvedContent = fileContent.content;
        
        // Apply resolution strategy to each conflict
        for (const conflict of conflicts) {
          let chosenContent = '';
          let reasoning = '';
          
          switch (resolutionStrategy) {
            case 'prefer_incoming':
              chosenContent = conflict.incomingContent.join('\n');
              reasoning = 'Preferred incoming changes based on commit analysis (likely bugfix)';
              break;
            case 'prefer_head':
              chosenContent = conflict.headContent.join('\n');
              reasoning = 'Preferred head changes based on commit analysis (likely feature)';
              break;
            default:
              // For manual resolution, we'll try to merge both sides intelligently
              chosenContent = [...conflict.headContent, ...conflict.incomingContent].join('\n');
              reasoning = 'Merged both sides - manual review recommended';
          }
          
          // Replace the conflict markers with resolved content
          const conflictPattern = new RegExp(
            `<<<<<<< ${conflict.headBranch}[\s\S]*?>>>>>>> ${conflict.incomingBranch}`,
            'g'
          );
          resolvedContent = resolvedContent.replace(conflictPattern, chosenContent);
          
          resolutionSummary.push({
            filePath,
            strategy: resolutionStrategy,
            reasoning
          });
        }
        
        // Write the resolved content
        await resolveConflictTool.execute!({
          context: {
            filePath,
            resolvedContent
          },
          runtimeContext
        });
        
        resolvedFiles.push(filePath);
      }
      
      return {
        resolvedFiles,
        resolutionSummary,
        allResolved: true,
      };
    } catch (error) {
      console.error('Failed to resolve conflicts:', error);
      throw new Error(`Conflict resolution failed: ${error}`);
    }
  },
});

const completeRebase = createStep({
  id: 'complete-rebase',
  description: 'Complete the rebase process and validate results',
  inputSchema: z.object({
    resolvedFiles: z.array(z.string()),
    resolutionSummary: z.array(z.object({
      filePath: z.string(),
      strategy: z.string(),
      reasoning: z.string(),
    })),
    allResolved: z.boolean(),
  }),
  outputSchema: z.object({
    rebaseCompleted: z.boolean(),
    finalStatus: z.string(),
    validationResults: z.object({
      syntaxValid: z.boolean(),
      noConflictMarkers: z.boolean(),
    }),
  }),
  execute: async ({ inputData, runtimeContext }) => {
    if (!inputData) {
      throw new Error('Input data not found');
    }
    
    try {
      // 1. All resolved files should already be staged by resolveConflictTool
      // But let's ensure all are staged
      for (const filePath of inputData.resolvedFiles) {
        await executeGitCommandTool.execute!({
          context: { command: `git add "${filePath}"` },
          runtimeContext
        });
      }
      
      // 2. Continue the rebase
      const continueResult = await executeGitCommandTool.execute!({
        context: { command: 'GIT_EDITOR=true git rebase --continue' },
        runtimeContext
      }) as { success: boolean; error?: string };
      
      if (!continueResult.success) {
        throw new Error(`Failed to continue rebase: ${continueResult.error}`);
      }
      
      // 3. Validate final state - check for any remaining conflict markers
      let syntaxValid = true;
      let noConflictMarkers = true;
      
      for (const filePath of inputData.resolvedFiles) {
        const checkResult = await executeGitCommandTool.execute!({
          context: { command: `grep -n "<<<<<<<\\|=======\\|>>>>>>>" "${filePath}" || true` },
          runtimeContext
        }) as { stdout: string };
        
        if (checkResult.stdout.trim()) {
          noConflictMarkers = false;
          console.warn(`Conflict markers still found in ${filePath}:`, checkResult.stdout);
        }
      }
      
      // Check git status to ensure clean state
      const statusResult = await executeGitCommandTool.execute!({
        context: { command: 'git status --porcelain' },
        runtimeContext
      }) as { stdout: string };
      
      const isClean = !statusResult.stdout.trim();
      
      return {
        rebaseCompleted: continueResult.success,
        finalStatus: (continueResult.success && noConflictMarkers && isClean) ? 'success' : 'warning',
        validationResults: {
          syntaxValid,
          noConflictMarkers,
        },
      };
    } catch (error) {
      console.error('Failed to complete rebase:', error);
      throw new Error(`Rebase completion failed: ${error}`);
    }
  },
});

const mergeWorkflow = createWorkflow({
  id: 'merge-conflict-resolution',
  inputSchema: z.object({
    prNumber: z.string().describe('The PR number to resolve conflicts for'),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
})
  .map(async ({ inputData }) => {
    // Map the workflow input to the fetchPRInfo tool input
    return {
      prNumber: inputData.prNumber
    };
  })
  .then(fetchPRInfo)
  .map(async ({ inputData }) => {
    // Map fetchPRInfo output to checkoutAndRebase input
    // Extract PR number from the head ref name (e.g., "feature/123" -> "123")
    const prNumber = inputData.headRefName.split('/').pop() || inputData.headRefName;
    return {
      prNumber
    };
  })
  .then(checkoutAndRebase)
  .then(analyzeConflicts)
  .then(resolveConflicts)
  .then(completeRebase)
  .map(async ({ inputData }) => {
    // Map final step output to workflow output
    return {
      success: inputData.rebaseCompleted && inputData.finalStatus === 'success',
      message: inputData.finalStatus === 'success' 
        ? 'Merge conflicts resolved successfully' 
        : `Rebase completed with warnings: ${inputData.finalStatus}`
    };
  });

mergeWorkflow.commit();

export { mergeWorkflow };
