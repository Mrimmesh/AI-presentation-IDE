import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { setTimeout } from 'node:timers/promises';
import test from 'node:test';
import { JobQueue } from '../.build/core/job-queue.js';

const delay = (milliseconds = 10) => setTimeout(milliseconds);

async function waitFor(predicate, message) {
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay();
  }
  assert.fail(message);
}

test('job queue enforces LaTeX and Manim limits and reserves exclusive build-all work', async (t) => {
  const queue = new JobQueue(() => {});
  t.after(() => queue.close());
  const active = { latex: 0, manim: 0, exclusive: 0 };
  const maximum = { latex: 0, manim: 0 };
  const started = { latex: 0, manim: 0, exclusive: 0 };
  const releases = { latex: [], manim: [], exclusive: [] };

  const task = (lane, slideId) => ({
    kind: lane === 'manim' ? 'render-video' : 'build-slide',
    slideId,
    quality: null,
    lane,
    run: async ({ signal, setProgress }) => {
      active[lane] += 1;
      started[lane] += 1;
      if (lane !== 'exclusive') maximum[lane] = Math.max(maximum[lane], active[lane]);
      await new Promise((resolve) => {
        let completed = false;
        const finish = () => {
          if (completed) return;
          completed = true;
          signal.removeEventListener('abort', finish);
          active[lane] -= 1;
          resolve();
        };
        releases[lane].push(finish);
        signal.addEventListener('abort', finish, { once: true });
      });
      setProgress(0.5);
    },
  });

  const latexJobs = [
    queue.enqueue(task('latex', '001-tex-a')),
    queue.enqueue(task('latex', '002-tex-b')),
    queue.enqueue(task('latex', '003-tex-c')),
  ];
  const manimJobs = [
    queue.enqueue(task('manim', '004-video-a')),
    queue.enqueue(task('manim', '005-video-b')),
  ];
  const buildAllJob = queue.enqueue({
    ...task('exclusive', null),
    kind: 'build-all',
  });
  const afterBuildAllJob = queue.enqueue(task('latex', '006-after-build-all'));

  await waitFor(
    () => started.latex === 2 && started.manim === 1,
    'the queue did not start two LaTeX jobs and one Manim job',
  );
  assert.equal(queue.get(latexJobs[2].id).status, 'queued');
  assert.equal(queue.get(manimJobs[1].id).status, 'queued');
  assert.equal(queue.get(afterBuildAllJob.id).status, 'queued');

  assert.equal(queue.cancel(latexJobs[2].id).status, 'cancelled');
  releases.latex.shift()();
  await waitFor(() => started.latex === 2 && active.latex === 1, 'a released LaTeX slot was not freed');
  releases.latex.shift()();
  releases.manim.shift()();
  await waitFor(() => started.manim === 2, 'the second Manim job did not start');
  releases.manim.shift()();
  await waitFor(() => started.exclusive === 1, 'exclusive build-all work did not start after lane jobs');
  assert.equal(active.latex, 0);
  assert.equal(active.manim, 0);
  releases.exclusive.shift()();
  await waitFor(() => started.latex === 3, 'queued work after build-all did not resume');
  releases.latex.shift()();

  await waitFor(
    () => [latexJobs[0], latexJobs[1], ...manimJobs, buildAllJob, afterBuildAllJob]
      .every((job) => queue.get(job.id).status === 'succeeded'),
    'jobs did not finish successfully',
  );
  assert.deepEqual(maximum, { latex: 2, manim: 1 });
});

test('running job cancellation reaches a terminal cancelled state', async (t) => {
  const queue = new JobQueue(() => {});
  t.after(() => queue.close());
  let started = false;
  const job = queue.enqueue({
    kind: 'build-slide',
    slideId: '001-title',
    quality: null,
    lane: 'latex',
    run: async ({ signal }) => {
      started = true;
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
    },
  });

  test('cancelled process-backed job waits for its child process to exit', async (t) => {
    const queue = new JobQueue(() => {});
    t.after(() => queue.close());
    let child;
    const job = queue.enqueue({
      kind: 'build-slide',
      slideId: '001-title',
      quality: null,
      lane: 'latex',
      run: async ({ signal }) => {
        child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
          stdio: 'ignore',
          windowsHide: true,
        });
        await new Promise((resolve, reject) => {
          const abort = () => child.kill();
          const exit = () => {
            signal.removeEventListener('abort', abort);
            resolve();
          };
          signal.addEventListener('abort', abort, { once: true });
          child.once('error', reject);
          child.once('exit', exit);
          if (signal.aborted) abort();
        });
      },
    });
    await waitFor(() => child?.pid, 'child process did not start');
    queue.cancel(job.id);
    await waitFor(() => queue.get(job.id).status === 'cancelled', 'job did not reach cancelled state');
    assert.ok(child.exitCode !== null || child.signalCode !== null);
  });
  await waitFor(() => started, 'the job did not start');
  assert.equal(queue.cancel(job.id).status, 'running');
  await waitFor(() => queue.get(job.id).status === 'cancelled', 'the job did not cancel');
  assert.equal(queue.get(job.id).finishedAt === null, false);
});

test('slide deletion cancels scoped build-all work without cancelling another project', async (t) => {
  const queue = new JobQueue(() => {});
  t.after(() => queue.close());
  let buildAllStarted = false;
  let otherProjectStarted = false;
  const waitForCancellation = async ({ signal }) =>
    new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));

  const buildAll = queue.enqueue({
    kind: 'build-all',
    slideId: null,
    quality: null,
    lane: 'exclusive',
    scopeId: '/project-a',
    run: async (context) => {
      buildAllStarted = true;
      await waitForCancellation(context);
    },
  });
  const otherProjectJob = queue.enqueue({
    kind: 'build-slide',
    slideId: '001-title',
    quality: null,
    lane: 'latex',
    scopeId: '/project-b',
    run: async (context) => {
      otherProjectStarted = true;
      await waitForCancellation(context);
    },
  });

  await waitFor(() => buildAllStarted, 'build-all did not start');
  await queue.cancelSlideJobs('001-title', '/project-a');
  assert.equal(queue.get(buildAll.id).status, 'cancelled');
  await waitFor(() => otherProjectStarted, 'another project job was incorrectly cancelled');
  assert.equal(queue.get(otherProjectJob.id).status, 'running');
  await queue.cancelSlideJobs('001-title', '/project-b');
  assert.equal(queue.get(otherProjectJob.id).status, 'cancelled');
});
