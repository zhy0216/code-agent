import { z } from 'zod';
import { createTool } from '@mastra/core/tools';

const MAX_RESPONSE_SIZE = 5 * 1024 * 1024; // 5MB
const DEFAULT_TIMEOUT = 30 * 1000; // 30 seconds
const MAX_TIMEOUT = 120 * 1000; // 2 minutes

export const webfetchTool = createTool({
  id: 'web-fetch',
  description: `Fetches content from a URL and returns it in the specified format.

Usage:
- Supports HTTP and HTTPS URLs
- Can return content as text, HTML, or attempt markdown conversion
- Has a 5MB size limit and configurable timeout
- Includes proper user agent and headers for better compatibility

Security:
- Only allows HTTP/HTTPS protocols
- Enforces size limits to prevent memory issues
- Has timeout protection against hanging requests
- Uses appropriate headers to avoid being blocked`,

  inputSchema: z.object({
    url: z.string().describe('The URL to fetch content from (must start with http:// or https://)'),
    format: z.enum(['text', 'html', 'markdown']).default('text').describe('Format to return content in'),
    timeout: z.number().optional().describe('Timeout in seconds (max 120, default 30)'),
  }),

  execute: async (params) => {
    const { url, format = 'text', timeout: userTimeout } = params.context;

    // Validate URL
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      throw new Error('URL must start with http:// or https://');
    }

    const timeout = Math.min((userTimeout ?? DEFAULT_TIMEOUT / 1000) * 1000, MAX_TIMEOUT);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}: ${response.statusText}`);
      }

      // Check content length
      const contentLength = response.headers.get('content-length');
      if (contentLength && parseInt(contentLength) > MAX_RESPONSE_SIZE) {
        throw new Error('Response too large (exceeds 5MB limit)');
      }

      const content = await response.text();
      if (content.length > MAX_RESPONSE_SIZE) {
        throw new Error('Response too large (exceeds 5MB limit)');
      }

      const contentType = response.headers.get('content-type') || '';
      
      let processedContent = content;
      
      if (format === 'text' && contentType.includes('text/html')) {
        // Basic HTML to text conversion
        processedContent = content
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
          .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\s+/g, ' ')
          .trim();
      } else if (format === 'markdown' && contentType.includes('text/html')) {
        // Basic HTML to markdown conversion
        processedContent = content
          .replace(/<h([1-6])[^>]*>(.*?)<\/h[1-6]>/gi, (match, level, text) => {
            const hashes = '#'.repeat(parseInt(level));
            return `${hashes} ${text.replace(/<[^>]+>/g, '').trim()}\n\n`;
          })
          .replace(/<p[^>]*>(.*?)<\/p>/gi, '$1\n\n')
          .replace(/<br[^>]*>/gi, '\n')
          .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
          .replace(/<b[^>]*>(.*?)<\/b>/gi, '**$1**')
          .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
          .replace(/<i[^>]*>(.*?)<\/i>/gi, '*$1*')
          .replace(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)')
          .replace(/<code[^>]*>(.*?)<\/code>/gi, '`$1`')
          .replace(/<pre[^>]*>(.*?)<\/pre>/gi, '```\n$1\n```')
          .replace(/<ul[^>]*>(.*?)<\/ul>/gi, '$1')
          .replace(/<ol[^>]*>(.*?)<\/ol>/gi, '$1')
          .replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n')
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
          .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\n\s*\n\s*\n/g, '\n\n')
          .trim();
      }

      return {
        url,
        contentType,
        size: content.length,
        format,
        content: processedContent
      };

    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new Error(`Request timed out after ${timeout}ms`);
        }
        throw error;
      }
      throw new Error(`Failed to fetch URL: ${String(error)}`);
    }
  }
});
