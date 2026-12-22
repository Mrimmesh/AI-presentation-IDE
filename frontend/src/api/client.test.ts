import { describe, expect, it, vi } from 'vitest';
import { HttpApiClient, MockApiClient } from './client';
import { demoProject } from './mock-data';

describe('API clients', () => {
  it('returns an isolated demo snapshot from the mock client', async () => {
    const client = new MockApiClient();
    const first = await client.getProject();
    first.slides.pop();
    expect((await client.getProject()).slides).toHaveLength(demoProject.slides.length);
  });

  it('opens the requested project through the HTTP contract', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(demoProject), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new HttpApiClient('http://localhost:4317');

    await client.openProject('./fixtures/demo-lecture');

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:4317/api/project/open', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ path: './fixtures/demo-lecture' }),
    }));
  });

  it('provides a retryable message when the backend cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(new HttpApiClient().getProject()).rejects.toThrow(/backend could not be reached/i);
  });
});
