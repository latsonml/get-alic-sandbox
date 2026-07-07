export type AuthTestimonialKey = 'maria' | 'aisha';

export interface AuthTestimonial {
  quote: string;
  author: string;
  title: string;
}

export const authTestimonials: Record<AuthTestimonialKey, AuthTestimonial> = {
  maria: {
    quote:
      'Knowing our 30-day cash position before payroll week changed how we run the business.',
    author: 'Maria Santos',
    title: 'Owner, Santos Bakery',
  },
  aisha: {
    quote:
      "We recovered over-debited MCA payments with documentation our funders couldn't ignore.",
    author: 'Aisha Williams',
    title: 'Owner, Williams Logistics',
  },
};
