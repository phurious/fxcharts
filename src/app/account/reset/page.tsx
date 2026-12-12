import { PasswordReset } from '@/components/password-reset';
import { pageMetadata } from '@/lib/seo';
export const metadata=pageMetadata('Account recovery',undefined,'/account/reset',false);
export default function Page(){return <PasswordReset/>;}
