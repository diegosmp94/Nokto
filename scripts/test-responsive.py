"""Run with Playwright and Chromium against a local public/ server."""
from playwright.sync_api import sync_playwright
import sys

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium')
    page = browser.new_page()
    page.set_default_timeout(4000)
    page.route('https://**', lambda r: r.abort())
    for path in ['', 'prix.html','inscription.html','inscription-particulier.html','inscription-professionnel.html']:
        page.goto(sys.argv[1] + '/' + path)
        if not path:
            page.evaluate("document.querySelectorAll('nav [hidden]').forEach(x=>x.hidden=false)")
        if path=='prix.html':
            assert 'Saisissez' in page.locator('.quote-total').inner_text()
            page.locator('.quote-fields input').first.fill('100')
            assert '120' in page.locator('.quote-total').inner_text()
            page.locator('[data-tool=builder]').press('Enter')
            assert page.locator('[data-tool=builder]').get_attribute('aria-pressed')=='true'
        for width in [320,375,393,480,768,1024,1121,1280,1341,1440,1600]:
            page.set_viewport_size(dict(width=width,height=820))
            if not path:
                page.evaluate("document.querySelector('nav').classList.add('open')")
            overflow = page.evaluate("""() => [...document.querySelectorAll('header a,header button,main input, main button')].filter(e=>{
                const r=e.getBoundingClientRect()
                return r.width && (r.left < -1 || r.right > innerWidth+1) && !e.closest('[class*=rail]')
            }).map(e=>e.id||e.textContent.slice(0,20))""")
            assert not overflow and page.evaluate('document.documentElement.scrollWidth<=innerWidth'), (path,width,overflow[:5])
        print(path or 'Accueil','OK')
