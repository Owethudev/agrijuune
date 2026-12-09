import type { MouseEvent, Ref } from 'react';
import type { FaqPageCopy } from '../content/translations';
import { platformDemoId } from '../routing/routes';
import './InfoPages.css';

type FaqPageProps = {
  copy: FaqPageCopy;
  title: string;
  headingRef: Ref<HTMLHeadingElement>;
  onExploreDemo: (event: MouseEvent<HTMLAnchorElement>) => void;
};

export function FaqPage({
  copy,
  title,
  headingRef,
  onExploreDemo,
}: FaqPageProps) {
  return (
    <section
      className="page-content card info-page faq-page"
      aria-labelledby="faq-page-title"
    >
      <p className="page-eyebrow">{copy.eyebrow}</p>
      <h1 id="faq-page-title" ref={headingRef} tabIndex={-1}>
        {title}
      </h1>
      <p className="page-description">{copy.description}</p>

      <section className="faq-list" aria-label={copy.questionsLabel}>
        {copy.questions.map(({ id, question, answer }) => (
          <details className="faq-item" key={id}>
            <summary>{question}</summary>
            <div className="faq-item__answer">
              <p>
                {answer}
                {id === 'demo' && (
                  <>
                    {' '}
                    <a href={`/#${platformDemoId}`} onClick={onExploreDemo}>
                      {copy.demoLinkLabel}
                    </a>
                  </>
                )}
              </p>
            </div>
          </details>
        ))}
      </section>
    </section>
  );
}
