import { listTemplateSteps } from "@/lib/onboarding-service";
import { TemplateEditor } from "./template-editor";

export default async function AdminOnboardingPage() {
  const steps = await listTemplateSteps();
  return (
    <TemplateEditor
      steps={steps.map((s) => ({
        id: s.id,
        title: s.title,
        instructions: s.instructions,
        phase: s.phase,
        responsibleRole: s.responsibleRole,
        area: s.area,
        offsetDays: s.offsetDays,
        dependsOn: s.dependsOn,
        clientVisible: s.clientVisible,
        requiresClientAction: s.requiresClientAction,
        clientInstructions: s.clientInstructions,
        isActive: s.isActive,
      }))}
    />
  );
}
