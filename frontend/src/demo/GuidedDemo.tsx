import { useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { HomePageCopy, Language } from '../content/translations';
import { DashboardPreview } from './DashboardPreview';
import {
  DEMO_CAPABILITY_RECORDS,
  DEMO_DATA_NOTICE,
  DEMO_MACHINERY_RECORDS,
} from './demoData';
import './GuidedDemo.css';

type GuidedDemoProps = {
  copy: HomePageCopy['demo'];
  language: Language;
};

export function GuidedDemo({ copy, language }: GuidedDemoProps) {
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const [isDashboardOpen, setIsDashboardOpen] = useState(false);
  const previewButtonRef = useRef<HTMLButtonElement>(null);
  const shouldRestoreDashboardFocus = useRef(false);
  const completionHeadingRef = useRef<HTMLHeadingElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const shouldFocusStart = useRef(false);
  const capabilityHeadingRef = useRef<HTMLHeadingElement>(null);
  const shouldFocusFirstStep = useRef(false);
  const activeStepIndex =
    currentStep !== null && currentStep < DEMO_CAPABILITY_RECORDS.length
      ? currentStep
      : null;
  const activeCapability =
    activeStepIndex !== null ? DEMO_CAPABILITY_RECORDS[activeStepIndex] : null;
  const isComplete = currentStep === DEMO_CAPABILITY_RECORDS.length;

  useLayoutEffect(() => {
    if (isComplete) {
      completionHeadingRef.current?.focus();
    } else if (currentStep === null && shouldFocusStart.current) {
      shouldFocusStart.current = false;
      startButtonRef.current?.focus();
    } else if (currentStep === 0 && shouldFocusFirstStep.current) {
      shouldFocusFirstStep.current = false;
      capabilityHeadingRef.current?.focus();
    }
  }, [currentStep, isComplete]);

  useLayoutEffect(() => {
    if (!isDashboardOpen && shouldRestoreDashboardFocus.current) {
      shouldRestoreDashboardFocus.current = false;
      previewButtonRef.current?.focus();
    }
  }, [isDashboardOpen]);

  if (activeStepIndex !== null && !activeCapability) {
    throw new Error(`Missing demo capability for step ${activeStepIndex}.`);
  }

  function startDemo() {
    setCurrentStep(0);
    setIsDashboardOpen(true);
  }

  function closeDashboard() {
    shouldRestoreDashboardFocus.current = true;
    setIsDashboardOpen(false);
  }

  function showNextStep() {
    if (currentStep !== null && currentStep < DEMO_CAPABILITY_RECORDS.length) {
      setCurrentStep(currentStep + 1);
    }
  }

  function showPreviousStep(event: MouseEvent<HTMLButtonElement>) {
    if (currentStep !== null && currentStep > 0) {
      shouldFocusFirstStep.current =
        currentStep === 1 && document.activeElement === event.currentTarget;
      setCurrentStep(currentStep - 1);
    }
  }

  function restartDemo() {
    shouldFocusStart.current = true;
    setCurrentStep(null);
    setIsDashboardOpen(false);
  }

  return (
    <div className="guided-demo">
      <aside className="guided-demo__notice" role="note">
        <strong>{DEMO_DATA_NOTICE.title[language]}</strong>
        <p>{DEMO_DATA_NOTICE.description[language]}</p>
      </aside>

      {currentStep === null && (
        <div className="guided-demo__intro">
          <button
            className="button button--primary"
            type="button"
            onClick={startDemo}
            ref={startButtonRef}
          >
            {copy.startButton}
          </button>
        </div>
      )}

      {activeStepIndex !== null && activeCapability && (
        <div className="guided-demo__step">
          <div className="guided-demo__progress">
            <p aria-live="polite" aria-atomic="true">
              {copy.stepLabel} {activeStepIndex + 1} {copy.stepOfLabel}{' '}
              {DEMO_CAPABILITY_RECORDS.length}
            </p>
            <progress
              aria-label={copy.progressLabel}
              max={DEMO_CAPABILITY_RECORDS.length}
              value={activeStepIndex + 1}
            />
          </div>

          <article className="guided-demo__capability" aria-live="polite">
            <p className="guided-demo__badge">{copy.potentialLabel}</p>
            <h3 ref={capabilityHeadingRef} tabIndex={-1}>
              {activeCapability.title[language]}
            </h3>
            <p>{activeCapability.description[language]}</p>

            {activeCapability.id === 'machinery-register' && (
              <section
                className="guided-demo__machinery"
                aria-label={copy.machineryCardTitle}
              >
                <h4>{copy.machineryCardTitle}</h4>
                <dl>
                  <div>
                    <dt>{copy.machineryNameLabel}</dt>
                    <dd>{DEMO_MACHINERY_RECORDS[0].name[language]}</dd>
                  </div>
                  <div>
                    <dt>{copy.manufacturerLabel}</dt>
                    <dd>{DEMO_MACHINERY_RECORDS[0].manufacturer[language]}</dd>
                  </div>
                  <div>
                    <dt>{copy.modelLabel}</dt>
                    <dd>{DEMO_MACHINERY_RECORDS[0].model[language]}</dd>
                  </div>
                </dl>
              </section>
            )}
          </article>

          <nav
            className="guided-demo__controls"
            aria-label={copy.controlsLabel}
          >
            <button
              className="button button--secondary"
              type="button"
              onClick={showPreviousStep}
              disabled={activeStepIndex === 0}
            >
              {copy.backButton}
            </button>
            <button
              className="button button--primary"
              type="button"
              onClick={showNextStep}
            >
              {activeStepIndex === DEMO_CAPABILITY_RECORDS.length - 1
                ? copy.finishButton
                : copy.nextButton}
            </button>
            <button
              className="button button--secondary"
              type="button"
              onClick={restartDemo}
            >
              {copy.restartButton}
            </button>
            <button
              className="button button--secondary"
              type="button"
              ref={previewButtonRef}
              onClick={() => setIsDashboardOpen(true)}
            >
              {copy.dashboard.eyebrow}
            </button>
          </nav>
        </div>
      )}

      {isComplete && (
        <div className="guided-demo__completion" aria-live="polite">
          <h3 ref={completionHeadingRef} tabIndex={-1}>
            {copy.completionTitle}
          </h3>
          <p>{copy.completionDescription}</p>
          <button
            className="button button--primary"
            type="button"
            onClick={restartDemo}
          >
            {copy.restartButton}
          </button>
        </div>
      )}

      {isDashboardOpen && (
        <DashboardPreview
          copy={copy.dashboard}
          language={language}
          onClose={closeDashboard}
        />
      )}
    </div>
  );
}
