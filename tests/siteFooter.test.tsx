import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import SiteFooter from '../src/components/SiteFooter';
import { LangProvider } from '../src/i18n';

const render = (variant: 'full' | 'minimal') =>
  renderToStaticMarkup(
    <MemoryRouter>
      <LangProvider>
        <SiteFooter variant={variant} />
      </LangProvider>
    </MemoryRouter>,
  );

describe('SiteFooter variants', () => {
  it('minimal drops the kicker and puts the copyright after the button', () => {
    const html = render('minimal');
    expect(html).not.toContain('footer-kicker');
    expect(html).toContain('</button><small>');
  });

  it('full keeps the kicker and the copyright before the button', () => {
    const html = render('full');
    expect(html).toContain('footer-kicker');
    expect(html).toContain('</small><button');
  });
});
