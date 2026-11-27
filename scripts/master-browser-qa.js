async page => {
  const browser = page.context().browser()
  const base = 'http://127.0.0.1:4180/skydrop-freeze/'
  const evidence = '.impeccable/review/master/'
  const routes = {
    entrance: ['', 'When the route fails, the mission doesn’t have to.'], overview: ['overview', 'Operations overview'], planning: ['flight-planning', 'Flight Planning'], monitoring: ['live-monitoring', 'Live Monitoring'], samples: ['sample-tracking', 'Sample Tracking'], history: ['mission-history', 'Mission History'], benchmark: ['benchmark', 'Benchmark'], comparison: ['comparison', 'Same mission. Different decisions.'], replay: ['replay', 'Mission replay'], stress: ['stress-lab', 'Stress Lab'], judge: ['judge-demo', 'Operations overview'],
  }
  let checks = 0
  const check = (test, message) => { if (!test) throw Error(message); checks++ }
  const errors = []
  const observe = p => {
    p.on('pageerror', error => errors.push(error.message))
    p.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    p.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) errors.push(`${r.status()} ${r.url()}`) })
  }
  const sizes = [[1920,1080],[1440,900],[1366,768],[1024,768],[768,1024],[390,844],[360,800]]
  const p = await browser.newPage({ reducedMotion:'reduce' })
  const t = Date.UTC(2026,10,27,9)
  await p.clock.setFixedTime(new Date(t))
  observe(p)
  const heading = name => p.getByRole('heading', { name, exact:true })
  const button = name => p.getByRole('button', { name, exact:true })
  const link = name => p.getByRole('link', { name, exact:true })
  const visit = async name => {
    const [fragment, title] = routes[name]
    const response = await p.goto(base + (fragment ? `#${fragment}` : ''))
    if (response) check(response.ok(), `${name}: HTTP error`)
    await heading(title).waitFor()
  }
  const shot = name => p.screenshot({ path:`${evidence}${name}.jpg`, quality:82, animations:'disabled' })
  try {
    for (const [width,height] of sizes) {
      await p.setViewportSize({width,height})
      for (const name of Object.keys(routes)) {
        await visit(name)
        check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} overflows at ${width}px`)
        if (width === 1440 || width === 390) await shot(`${name}-${width}`)
      }
    }
    await p.setViewportSize({width:1440,height:900})
    await visit('planning')
    check(await button('Register sample').isDisabled(), 'registration not gated')
    await p.getByLabel('Use synthetic demo examples').check()
    await button('Apply suggestions').click()
    const weight = p.getByRole('spinbutton',{name:'Payload (kg)',exact:true})
    check(await weight.inputValue() === '0.81', 'unexpected seed estimate')
    await button('Confirm parameters').click()
    await weight.fill('0.87')
    check(await button('Register sample').isDisabled(), 'edit did not invalidate confirmation')
    await shot('intelligence-estimate')
    const finish = async offset => {
      for (const label of ['Confirm parameters','Register sample','Evaluate mission','Dispatch simulation']) await button(label).click()
      await p.clock.setFixedTime(new Date(t+offset+46000))
      await button('Go to lab handover').click()
      await p.getByRole('textbox',{name:'Fictional recipient label'}).fill('Lab Demo')
      await button('Confirm lab receipt').click()
      await p.getByText('Receipt confirmed',{exact:true}).waitFor()
      checks++
    }
    await finish(0)
    await shot('custody-receipt')
    await p.clock.setFixedTime(new Date(t+60000))
    await button('New request').click()
    await p.getByText('No estimate',{exact:true}).waitFor()
    await weight.fill('0.95')
    await finish(60000)
    await button('New request').click()
    await p.reload()
    await p.getByText('Matching examples (2)',{exact:true}).click()
    check((await p.getByRole('region',{name:'SkyDrop Intelligence'}).innerText()).includes('SD-1002'),'completed records missing after reload')
    await link('Mission History').click()
    await p.getByLabel('Flight outcome').selectOption('returned')
    check(await p.getByText('No records match this outcome.',{exact:false}).isVisible(),'empty history filter')
    await link('Back to SkyDrop').click()
    await p.reload()
    await link('Enter Mission Control').click()
    check(new URL(p.url()).hash === '#mission-history','workspace restore failed')
    await p.goBack(); await heading(routes.entrance[1]).waitFor()
    await p.goForward(); await heading(routes.history[1]).waitFor(); checks+=2
    await visit('benchmark')
    const started = Date.now()
    await button('Run benchmark').click()
    await p.getByText('Benchmark complete. Compared 336 scenario pairs.').waitFor({timeout:15000})
    const benchmarkMs = Date.now()-started
    const downloadPromise = p.waitForEvent('download')
    await button('Export JSON').click()
    const download = await downloadPromise
    await download.saveAs(`${evidence}benchmark-browser.json`)
    check((await download.failure()) === null,'browser export failed')
    await shot('benchmark-results')
    await visit('stress')
    await p.getByTestId('stress-run').click()
    await p.getByTestId('stress-phase-proposal').click()
    await p.getByTestId('stress-approval-gate').waitFor()
    check(await p.getByTestId('stress-approve').isDisabled(),'approval before operator choice')
    const raw = () => p.evaluate(() => localStorage.getItem('skydrop.missions.v1'))
    const before = await raw()
    for (const policy of ['static','adaptive']) {
      const choices = p.getByTestId(`stress-choice-${policy}`)
      const choice = policy === 'adaptive' ? choices.filter({hasText:/Summit/}).first() : choices.first()
      if (await choices.count()) await (policy === 'adaptive' ? p.getByLabel(/Select:.*Summit/).first() : choice).check()
    }
    await shot('stress-manual-approval')
    await p.getByTestId('stress-approve').click()
    await p.getByTestId('stress-phase-receipt').click()
    check(await p.getByTestId('stress-lane-static').getAttribute('data-outcome') === 'stopped','unexpected static result')
    check(await p.getByTestId('stress-lane-adaptive').getAttribute('data-outcome') === 'delivered','unexpected adaptive result')
    check(await raw() === before,'stress wrote operator records')
    check(errors.length === 0, errors.join('\n'))
    return { checks, viewportCount:sizes.length, routes:Object.keys(routes).length, benchmarkMs, errors }
  } finally { await p.close() }
}
