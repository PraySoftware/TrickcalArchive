async (page) => {
  const assert = (condition, message) => {
    if (!condition) throw Error(message);
  };
  await page.goto('http://127.0.0.1:5180');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(
    () => window.audioPlayer && !window.audioPlayer.engine.snapshot().loading,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: '播放', exact: true }).click();
  await page.waitForFunction(() => window.audioPlayer.engine.diagnostics().playing);
  await page.waitForTimeout(500);
  const playback = await page.evaluate(() => ({
    diagnostics: window.audioPlayer.engine.diagnostics(),
    peak: Math.max(...window.audioPlayer.engine.fft()),
  }));
  assert(playback.peak > -80, 'No real audio spectrum');
  await page.getByRole('button', { name: 'A–B 循环', exact: true }).click();
  await page.getByRole('textbox', { name: 'A点时间', exact: true }).fill('0:01.250');
  await page.getByRole('textbox', { name: 'A点时间', exact: true }).press('Enter');
  await page.getByRole('textbox', { name: 'B点时间', exact: true }).fill('0:01.500');
  await page.getByRole('textbox', { name: 'B点时间', exact: true }).press('Enter');
  await page.evaluate(() => (window.loopSource = window.audioPlayer.engine.player));
  const positions = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(60);
    positions.push(await page.evaluate(() => window.audioPlayer.engine.position()));
  }
  assert(
    positions.every((x) => x >= 1.25 && x < 1.5),
    'AB playhead escaped range',
  );
  assert(
    positions.some((x, i) => i > 0 && x < positions[i - 1]),
    'AB never wrapped',
  );
  const native = await page.evaluate(() => {
    const e = window.audioPlayer.engine,
      p = e.player,
      source = [...p._activeSources][0]._source;
    return {
      sameSource: window.loopSource === p,
      loop: source.loop,
      start: source.loopStart,
      end: source.loopEnd,
    };
  });
  assert(
    native.sameSource && native.loop && native.start === 1.25 && native.end === 1.5,
    'AB was not a single native looping source',
  );
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  const paused = await page.evaluate(() => window.audioPlayer.engine.position());
  await page.waitForTimeout(120);
  assert(
    await page.evaluate((n) => window.audioPlayer.engine.position() === n, paused),
    'Pause clock advanced',
  );
  await page.getByRole('slider', { name: '音量', exact: true }).focus();
  await page.keyboard.press('Home');
  assert(
    await page.evaluate(() => window.audioPlayer.engine.snapshot().volume === 0),
    'Volume slider Home failed',
  );
  await page.keyboard.press('End');
  assert(
    await page.evaluate(() => window.audioPlayer.engine.snapshot().volume === 1),
    'Volume slider End failed',
  );
  await page.getByRole('button', { name: '收藏 大厅', exact: true }).click();
  await page.getByRole('textbox', { name: '搜索音乐', exact: true }).fill('WorldTree_Night');
  assert((await page.locator('.track-row').count()) === 1, 'Search did not filter');
  await page.getByRole('button', { name: '播放 世界树 夜晚', exact: true }).click();
  await page.waitForFunction(
    () =>
      window.audioPlayer.engine.snapshot().track.id === 'BGM_WorldTree_Night' &&
      !window.audioPlayer.engine.snapshot().loading,
  );
  await page.getByRole('button', { name: '清空搜索', exact: true }).click();
  await page.getByRole('button', { name: '角色', exact: true }).click();
  await page.getByRole('button',{name:'添加人物',exact:true}).first().click();
  await page.getByRole('textbox',{name:'搜索人物'}).fill('埃尔芬');
  await page.getByRole('button',{name:'添加埃尔芬',exact:true}).click();
  await page.getByRole('button',{name:'关闭人物设置',exact:true}).click();
  await page.waitForSelector('.actor-scene canvas');
  await page.waitForTimeout(1300);
  assert(
    (await page.locator('.actor-scene [role=alert]').count()) === 0,
    'Spine loading failed',
  );
  await page.getByRole('button', { name: 'A–B 循环', exact: true }).click();
  await page.screenshot({ path: 'output/playwright/desktop-playing.png' });
  await page.getByRole('button', { name: '切换场景', exact: true }).click();
  await page.getByRole('button', { name: '月光森林', exact: true }).click();
  await page.getByRole('button', { name: '关闭场景选择', exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.screenshot({ path: 'output/playwright/desktop-720.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '曲库', exact: true }).click();
  await page.screenshot({ path: 'output/playwright/mobile.png' });
  const mobile = await page.evaluate(() => {
    const p = document.querySelector('.player-panel').getBoundingClientRect();
    return {
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      top: p.top,
      bottom: p.bottom,
      height: innerHeight,
    };
  });
  assert(
    mobile.scroll === mobile.width && mobile.top >= 0 && mobile.bottom <= mobile.height,
    'Mobile overflow',
  );
  await page.getByRole('button', { name: 'A–B 循环', exact: true }).click();
  await page.screenshot({ path: 'output/playwright/mobile-ab.png' });
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  const offline = await page.evaluate(async () => {
    const url = performance
      .getEntriesByType('resource')
      .find((x) => /deps\/tone\.js/.test(x.name)).name;
    const Tone = await import(url);
    const result = [];
    for (const [label, a, b] of [
      ['track', 0, 4800],
      ['ab', 480, 1920],
    ]) {
      let expected;
      const rendered = await Tone.Offline(
        (context) => {
          const buffer = context.createBuffer(1, 4800, 48000);
          expected = buffer.getChannelData(0);
          for (let i = 0; i < expected.length; i++) expected[i] = 0.2 + 0.08 * Math.sin(i * 0.03);
          new Tone.Player({
            url: buffer,
            loop: true,
            loopStart: a / 48000,
            loopEnd: b / 48000,
            fadeIn: 0,
            fadeOut: 0,
          })
            .toDestination()
            .start(0, a / 48000);
        },
        1,
        1,
        48000,
      );
      const samples = rendered.getChannelData(0);
      let maxError = 0,
        zeros = 0;
      for (let i = 0; i < samples.length; i++) {
        const exp = expected[a + (i % (b - a))];
        maxError = Math.max(maxError, Math.abs(samples[i] - exp));
        if (samples[i] === 0) zeros++;
      }
      result.push({
        label,
        samples: samples.length,
        boundaries: Math.floor(samples.length / (b - a)),
        maxError,
        zeroSamples: zeros,
      });
    }
    return result;
  });
  assert(
    offline.every((x) => x.maxError < 1e-6 && x.zeroSamples === 0),
    'Sample discontinuity or inserted silence',
  );
  const races = await page.evaluate(async () => {
    const { engine, library } = window.audioPlayer;
    const requests = library.tracks.slice(0, 4).map((t) => engine.load(t, true));
    await Promise.all(requests);
    await new Promise((r) => setTimeout(r, 100));
    const d = engine.diagnostics();
    const sources = [...engine.player._activeSources].filter((s) => !s._sourceStopped).length;
    return {
      ...d,
      id: engine.snapshot().track.id,
      expected: library.tracks[3].id,
      active: sources,
    };
  });
  assert(races.id === races.expected && races.active === 1, 'Rapid track changes overlapped');
  const seeks = await page.evaluate(async () => {
    const e = window.audioPlayer.engine;
    for (let i = 0; i < 10; i++) {
      e.seek(i);
      e.setLoop(i % 2 ? 'off' : 'track');
    }
    await new Promise((r) => setTimeout(r, 100));
    return {
      active: e.player._activeSources.size,
      position: e.position(),
      playing: e.snapshot().playing,
    };
  });
  assert(seeks.active === 1 && seeks.playing, 'Manual seek and loop changes retained old sources');
  const ending = await page.evaluate(async () => {
    const { engine: e, library } = window.audioPlayer;
    const before = e.snapshot().track.id,
      index = library.tracks.findIndex((t) => t.id === before);
    e.pause();
    e.setLoop('off');
    e.seek(e.snapshot().duration - 0.15);
    await e.play();
    await new Promise((r) => setTimeout(r, 700));
    return {
      before,
      id: e.snapshot().track.id,
      expected: library.tracks[index + 1].id,
      playing: e.snapshot().playing,
    };
  });
  assert(ending.id === ending.expected && ending.playing, 'Natural end did not advance once');
  await page.evaluate(() => {
    window.audioPlayer.engine.setLoop('track');
    window.audioPlayer.engine.seek(0);
    window.audioPlayer.engine.setVolume(0.7);
    localStorage.removeItem('tap.favorites');
  });
  return { playback, positions, native, mobile, offline, races, seeks, ending };
}
