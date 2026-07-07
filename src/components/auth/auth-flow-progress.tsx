import { cn } from '@/lib/utils';

const AUTH_FLOW_TOTAL_STEPS = 5;

interface AuthFlowProgressProps {
  currentStep: number;
  totalSteps?: number;
  className?: string;
}

export function AuthFlowProgress({
  currentStep,
  totalSteps = AUTH_FLOW_TOTAL_STEPS,
  className,
}: AuthFlowProgressProps) {
  return (
    <div
      className={cn('flex gap-1', className)}
      role="progressbar"
      aria-valuenow={currentStep}
      aria-valuemin={1}
      aria-valuemax={totalSteps}
      aria-label={`Step ${currentStep} of ${totalSteps}`}
    >
      {Array.from({ length: totalSteps }, (_, index) => (
        <div
          key={index}
          className={cn(
            'h-0.5 min-w-0 flex-1 rounded-full transition-colors duration-100 ease-linear',
            index < currentStep ? 'bg-brand' : 'bg-stroke',
          )}
        />
      ))}
    </div>
  );
}
