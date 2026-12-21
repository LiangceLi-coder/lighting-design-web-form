import React, { useEffect, useRef, useState } from "react";
import { useForm, FormProvider } from "react-hook-form";
import Step1BasicInfo from "../components/Step1BasicInfo";
import Step2Transport from "../components/Step2BasicInfo";
import Step3LightingDesign from "../components/Step3LightingInfo";
import PreSubmissionChecklist from "../components/PreSubmissionChecklist";
import FinishPage from "./FinishPage";
import { clearDraft, defaults, loadDraft, saveDraft } from "../form";

export default function MultiStepForm() {
  const [initialDraft] = useState(loadDraft);
  const methods = useForm({ defaultValues: initialDraft.values });
  const { getValues, watch, reset } = methods;
  const [step, setStep] = useState(initialDraft.step);
  const [submissionResult, setSubmissionResult] = useState(null);
  const section = useRef(null);
  const previous = useRef(initialDraft.step);

  useEffect(() => {
    if (step !== previous.current) {
      section.current?.scrollIntoView({ block: "start" });
      previous.current = step;
    }
    if (step === 5) {
      clearDraft();
      reset(defaults);
      return;
    }
    saveDraft(step, getValues());
    const subscription = watch((values) => saveDraft(step, values));
    return () => subscription.unsubscribe();
  }, [getValues, reset, watch, step]);

  // Use absolute steps so two clicks cannot skip an entire page.
  return (
    <FormProvider {...methods}>
      <div ref={section}>
        {step === 1 && <Step1BasicInfo onNext={() => setStep(2)} />}
        {step === 2 && <Step2Transport onNext={() => setStep(3)} onBack={() => setStep(1)} />}
        {step === 3 && <Step3LightingDesign onNext={() => setStep(4)} onBack={() => setStep(2)} />}
        {step === 4 && (
          <PreSubmissionChecklist
            onSubmissionComplete={(result) => {
              setSubmissionResult(result);
              setStep(5);
            }}
            onEdit={setStep}
          />
        )}
        {step === 5 && (
          <FinishPage result={submissionResult} onReturnHome={() => {
            setSubmissionResult(null);
            setStep(1);
          }} />
        )}
      </div>
    </FormProvider>
  );
}
