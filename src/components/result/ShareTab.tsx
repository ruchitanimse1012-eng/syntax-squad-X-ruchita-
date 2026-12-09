import { memo, useMemo, useState } from 'react';
import { Check, Copy, Mail, MessageCircle } from 'lucide-react';
import type { ApprovedOutputs, EventInput } from '../../engine/types';
import {
  buildGuestInviteDraft,
  buildVendorBriefDraft,
} from '../../utils/shareTemplates';

interface ShareTabProps {
  input: EventInput;
  approved: Required<ApprovedOutputs>;
}

/** Shareable Guest Invitation and Vendor Brief tab. */
export const ShareTab = memo(function ShareTab({ input, approved }: ShareTabProps) {
  const [copied, setCopied] = useState<'invite' | 'vendor' | null>(null);

  const inviteDraft = useMemo(
    () => buildGuestInviteDraft(input, approved),
    [input, approved]
  );
  const vendorBrief = useMemo(
    () => buildVendorBriefDraft(input, approved),
    [input, approved]
  );

  const copyText = async (key: 'invite' | 'vendor', text: string): Promise<void> => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-bold text-stone-900">
              Guest Invitation Draft
            </h3>
            <p className="text-xs text-stone-600">
              Ready to send via WhatsApp or email
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copyText('invite', inviteDraft.body)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              {copied === 'invite' ? (
                <Check className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copied === 'invite' ? 'Copied' : 'Copy invite'}
            </button>
            <a
              href={`mailto:?subject=${encodeURIComponent(
                inviteDraft.subject
              )}&body=${encodeURIComponent(inviteDraft.body)}`}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Email
            </a>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(inviteDraft.body)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-700"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              WhatsApp
            </a>
          </div>
        </div>

        <pre className="mt-4 whitespace-pre-wrap rounded-xl border border-stone-200 bg-white p-4 font-sans text-sm leading-relaxed text-stone-800">
          {inviteDraft.body}
        </pre>
      </div>

      <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-bold text-stone-900">
              Vendor &amp; Operations Brief
            </h3>
            <p className="text-xs text-stone-600">
              Shareable summary of site timings and INR budget allocations
            </p>
          </div>
          <button
            type="button"
            onClick={() => void copyText('vendor', vendorBrief)}
            className="inline-flex min-h-[36px] items-center gap-1.5 self-start rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 sm:self-auto"
          >
            {copied === 'vendor' ? (
              <Check className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied === 'vendor' ? 'Copied' : 'Copy brief'}
          </button>
        </div>

        <pre className="mt-4 whitespace-pre-wrap rounded-xl border border-stone-200 bg-white p-4 font-mono text-xs leading-relaxed text-stone-800">
          {vendorBrief}
        </pre>
      </div>
    </div>
  );
});
