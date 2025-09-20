/**
 * Utility functions for tool parameter extraction
 */

/**
 * Extracts tool parameters from different parameter structures used by V2 models
 * @param params - The parameters object from the tool call
 * @returns The extracted parameters
 */
export function extractToolParams(params: any): any {
  // Handle different parameter structures
  if (params.context && typeof params.context === 'object') {
    // Parameters are nested in context object (V2 models with generateVNext)
    return params.context;
  } else if (params && typeof params === 'object') {
    // Parameters are at the root level
    return params;
  } else {
    // Fallback to empty object
    return {};
  }
}
