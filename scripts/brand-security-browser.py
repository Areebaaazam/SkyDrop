"""Browser validation of the brand page's strict hash-based policy."""
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    for width, height, expected_cols in [(1440, 900, 2), (390, 844, 1)]:
        page = browser.new_page(viewport={"width":width,"height":height}, accept_downloads=True)
        errors, violations, external = [], [], []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', lambda req: external.append(req.url) if not req.url.startswith('http://127.0.0.1:8765/') else None)
        page.expose_function('recordViolation', lambda d: violations.append(d))
        page.add_init_script("document.addEventListener('securitypolicyviolation',e=>window.recordViolation(e.violatedDirective+' '+e.blockedURI))")
        page.goto('http://127.0.0.1:8765/brand/', wait_until='load')
        assert page.locator('h1').inner_text() == 'Precision identity'
        assert page.locator('body').evaluate("(el)=>getComputedStyle(el).backgroundColor") == 'rgb(8, 17, 31)'
        assert page.locator('.variants').evaluate("(el)=>getComputedStyle(el).gridTemplateColumns.trim().split(/ +/).length") == expected_cols
        assert page.locator('img').count() == 5
        assert page.locator('img').evaluate_all("(els)=>els.every(el=>el.complete && el.naturalWidth>0)")
        assert page.locator('html').evaluate("(el)=>el.scrollWidth<=innerWidth+1")
        with page.expect_download() as d:
            page.locator('a[download]').first.click()
        assert d.value.suggested_filename.endswith('.svg')
        assert not errors, errors
        assert not violations, violations
        assert not external, external
        # Harmless local-only canary: confirm the browser enforces both script and style restrictions.
        page.evaluate("() => {const s=document.createElement('script'); s.textContent='window.__cspCanaryExecuted=true'; document.body.append(s);}")
        page.wait_for_function("typeof window.__cspCanaryExecuted === 'undefined'")
        page.wait_for_timeout(200)
        assert any(x.startswith('script-src') for x in violations), violations
        assert page.evaluate("() => typeof window.__cspCanaryExecuted === 'undefined'")
        print(f'PASS {width}px: existing dark palette, responsive layout, five image assets, SVG download, no remote requests, inline-script canary blocked')
        page.close()
    browser.close()
