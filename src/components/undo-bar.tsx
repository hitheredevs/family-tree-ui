import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Undo2, X } from 'lucide-react';
import { useFamilyTree, type UndoEntry } from '../state/family-tree-context';

/** How long the offer to undo a new change stays up */
const OFFER_MS = 15_000;
/** How long "Undone" (or an error) stays up */
const RESULT_MS = 4_000;

const isApple =
	typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * Snackbar for the latest change, with a tappable Undo: phones have no
 * Ctrl/⌘+Z. It shows for a few seconds after each change and after each
 * undo; the tree toolbar keeps an Undo button for later.
 *
 * Sits just above the bottom nav on phones, clear of the member count
 * (bottom-left) and the zoom buttons (bottom-right); centred on desktop.
 */
export function UndoBar() {
	const { state, undo, undoing, undoResult } = useFamilyTree();
	const stack = state.undoStack;
	const top: UndoEntry | null = stack[stack.length - 1] ?? null;

	/* Offer to undo a change only when it is new: an undo uncovers older
	 * entries, and those shouldn't pop up on their own. */
	const [offer, setOffer] = useState<UndoEntry | null>(null);
	const prevLength = useRef(stack.length);
	useEffect(() => {
		const grew = stack.length > prevLength.current;
		prevLength.current = stack.length;
		setOffer((current) => {
			if (grew) return top;
			return current && stack.includes(current) ? current : null;
		});
	}, [stack, top]);
	useEffect(() => {
		if (!offer) return;
		const timer = window.setTimeout(() => setOffer(null), OFFER_MS);
		return () => window.clearTimeout(timer);
	}, [offer]);

	const [hiddenResultId, setHiddenResultId] = useState<number | null>(null);
	useEffect(() => {
		if (!undoResult) return;
		const timer = window.setTimeout(() => setHiddenResultId(undoResult.id), RESULT_MS);
		return () => window.clearTimeout(timer);
	}, [undoResult]);

	const result = undoResult && undoResult.id !== hiddenResultId ? undoResult : null;
	// A fresh change wins over the result of an earlier undo
	const showOffer = offer !== null && offer === top && (!result || undoing);

	if (!showOffer && !result && !undoing) return null;

	return (
		<div
			role='status'
			aria-live='polite'
			className='pointer-events-none absolute left-3 right-16 bottom-[4.5rem] z-[60] flex md:left-0 md:right-0 md:bottom-6 md:justify-center'
		>
			<div className='pointer-events-auto flex min-h-12 w-full max-w-md items-center gap-2 rounded-2xl bg-stone-900/95 py-1.5 pl-3.5 pr-1 text-sm text-stone-100 shadow-xl shadow-stone-900/25 backdrop-blur-sm'>
				{undoing ? (
					<>
						<span className='inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent' />
						<span className='min-w-0 flex-1'>Undoing…</span>
					</>
				) : showOffer && offer ? (
					<>
						<span className='line-clamp-3 min-w-0 flex-1 text-[13px] leading-snug' title={offer.label}>
							{offer.label}
						</span>
						<span className='hidden shrink-0 text-xs text-stone-400 pointer-fine:inline'>
							{isApple ? '⌘Z' : 'Ctrl+Z'}
						</span>
						<button
							type='button'
							onClick={() => void undo()}
							className='flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 font-semibold text-emerald-300 transition-colors hover:bg-white/10 active:bg-white/15'
						>
							<Undo2 size={16} className='hidden sm:block' />
							Undo
						</button>
						<button
							type='button'
							onClick={() => setOffer(null)}
							aria-label='Dismiss'
							className='flex h-10 w-9 shrink-0 items-center justify-center rounded-xl text-stone-400 transition-colors hover:bg-white/10 active:bg-white/15'
						>
							<X size={16} />
						</button>
					</>
				) : result?.ok ? (
					<>
						<Check size={16} className='shrink-0 text-emerald-400' />
						<span className='line-clamp-3 min-w-0 flex-1 text-[13px] leading-snug' title={result.label}>
							Undone: {result.label}
						</span>
						<button
							type='button'
							onClick={() => setHiddenResultId(result.id)}
							aria-label='Dismiss'
							className='flex h-10 w-9 shrink-0 items-center justify-center rounded-xl text-stone-400 transition-colors hover:bg-white/10 active:bg-white/15'
						>
							<X size={16} />
						</button>
					</>
				) : result ? (
					<>
						<AlertCircle size={16} className='shrink-0 text-red-400' />
						<span className='line-clamp-3 min-w-0 flex-1 text-[13px] leading-snug' title={result.error}>
							Couldn't undo: {result.error}
						</span>
						<button
							type='button'
							onClick={() => void undo()}
							className='flex h-10 shrink-0 items-center rounded-xl px-3 font-semibold text-emerald-300 transition-colors hover:bg-white/10 active:bg-white/15'
						>
							Retry
						</button>
					</>
				) : null}
			</div>
		</div>
	);
}
