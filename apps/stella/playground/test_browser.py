"""Exercise the downloadable HTML from file:// in a fresh browser profile."""

import argparse
import hashlib
import json
from pathlib import Path
import tempfile

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('html', type=Path)
parser.add_argument('--engine', choices=('chromium', 'firefox', 'webkit'), default='chromium')
parser.add_argument('--browser', type=Path)
parser.add_argument('--report', type=Path)
parser.add_argument('--screenshot', type=Path)
args = parser.parse_args()
html = args.html.resolve(strict=True)
curriculum = json.loads((Path(__file__).parent / 'curriculum.json').read_text(encoding='utf-8'))
checks = []

with sync_playwright() as playwright:
    browser = getattr(playwright, args.engine).launch(executable_path=args.browser, headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 950}, accept_downloads=True)
    page = context.new_page()
    page.set_default_timeout(8_000)
    remote = []
    errors = []
    page.on('request', lambda request: remote.append(request.url) if request.url.startswith(('http:', 'https:')) else None)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(html.as_uri())
    expect(page.get_by_role('heading', name='Умный турникет')).to_be_visible()
    expect(page.locator('#status')).to_contain_text('Ошибок типов не найдено')
    page.locator('#run').click()
    expect(page.locator('#status')).to_have_text('Пройдено 0 из 2.')
    page.locator('#hint summary').click()
    expect(page.locator('#hint-text')).to_be_visible()
    checks.extend(['offline-file', 'visible-hint', 'incorrect-solution'])

    for task in curriculum:
        page.get_by_role('button', name=task['title'], exact=True).click()
        if task['id'] == 'signal':
            expect(page.locator('#status')).to_contain_text('Исправь ошибки')
            page.locator('#diagnostics button').first.click()
            assert page.locator('#code').evaluate('(editor) => document.activeElement === editor')
            checks.append('diagnostic-navigation')
        page.locator('#solution summary').click()
        expect(page.locator('#solution-code')).to_have_text(task['solution'].strip(), use_inner_text=True)
        page.locator('#apply-solution').click()
        page.locator('#run').click()
        count = len(task['cases'])
        try:
            expect(page.locator('#status')).to_have_text(f'Пройдено {count} из {count}.')
        except AssertionError as error:
            details = page.locator('#diagnostics').inner_text() or page.locator('#cases').inner_text()
            raise AssertionError(f"{task['id']}: {details}") from error
        expect(page.locator('#cases li')).to_have_count(count)
    expect(page.locator('#progress')).to_have_text(f'{len(curriculum)} из {len(curriculum)}')
    checks.append('all-exercise-solutions')

    # A user can undo replacement without changing the saved task catalog.
    page.get_by_role('button', name='Табло очереди, проверено', exact=True).click()
    solution = curriculum[3]['solution']
    page.locator('#reset').click()
    expect(page.locator('#code')).to_have_value(curriculum[3]['starter'])
    page.locator('#undo').click()
    expect(page.locator('#code')).to_have_value(solution)
    checks.append('reset-and-undo')
    page.reload()
    expect(page.get_by_role('heading', name='Табло очереди')).to_be_visible()
    expect(page.locator('#code')).to_have_value(solution)
    expect(page.locator('#progress')).to_have_text(f'{len(curriculum)} из {len(curriculum)}')
    checks.append('draft-and-progress-after-reload')

    with page.expect_download() as downloaded:
        page.locator('#download').click()
    with tempfile.TemporaryDirectory(prefix='stella-playground-export-') as tmp:
        path = Path(tmp) / 'queue.stella'
        downloaded.value.save_as(path)
        assert downloaded.value.suggested_filename == 'queue.stella'
        assert path.read_text(encoding='utf-8') == solution
    checks.append('local-download')

    page.locator('#code').fill('language core;\nfn main(n : Nat) -> Nat { return main(n) }\n')
    page.locator('#run').click()
    expect(page.locator('#cases')).to_contain_text('Вычисление остановлено.')
    checks.append('evaluation-budget')
    page.locator('#code').evaluate("(editor) => {editor.value = 'я'.repeat(20000); editor.dispatchEvent(new Event('input'));}")
    expect(page.locator('#status')).to_have_text('Вставь код короче 32 КиБ.')
    checks.append('input-byte-budget')
    page.locator('#code').fill(solution)
    page.locator('#run').click()
    page.get_by_role('button', name='Умный турникет, проверено', exact=True).click()
    page.locator('#run').click()
    expect(page.locator('#status')).to_have_text('Пройдено 2 из 2.')
    checks.append('stale-results-refused')

    if args.screenshot:
        page.screenshot(path=args.screenshot, full_page=True)
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    expect(page.get_by_role('button', name='Проверить')).to_be_visible()
    checks.append('mobile-layout')
    csp = page.locator('meta[http-equiv="Content-Security-Policy"]').get_attribute('content')
    assert "connect-src 'none'" in csp and 'worker-src blob:' in csp and "'unsafe-eval'" not in csp
    assert 'MIT License' in page.locator('#license-notices').text_content()
    assert remote == [] and errors == [], {'remote': remote, 'errors': errors}
    checks.append('no-network')
    result = {'browser':browser.version, 'checks':checks,'exerciseCount':len(curriculum),
        'htmlSha256':hashlib.sha256(html.read_bytes()).hexdigest()}
    browser.close()
    if args.report:
        args.report.write_text(json.dumps(result, indent=2)+'\n')
    print(json.dumps(result))
