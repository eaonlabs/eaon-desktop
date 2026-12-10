import { Check, CornerDownRight, X } from '../icons'
import type { WorkerMailAnswer } from '@shared/workers'

/**
 * The user's answer to a worker's question, in its thread: the question it
 * answers as a quiet line, then the decision (for an approval) and whatever
 * they wrote, in their own bubble. Never the line the model reads
 * ("[Answer to …] Approved: … You may now make exactly that call once.").
 */
export function AnswerMail({ answer }: { answer: WorkerMailAnswer & { said: string } }): JSX.Element {
  const decided = answer.approved !== undefined
  return (
    <div className="msg-answer">
      <span className="msg-answer__re" title={answer.question}>
        <CornerDownRight size={12} strokeWidth={2.2} aria-hidden="true" />
        <span className="msg-answer__question">{answer.question}</span>
      </span>
      {decided && (
        <div className="msg-answer__decision" data-approved={answer.approved || undefined}>
          {answer.approved ? <Check size={13} strokeWidth={2.4} aria-hidden="true" /> : <X size={13} strokeWidth={2.4} aria-hidden="true" />}
          <span>
            <b>{answer.approved ? 'Approved' : 'Declined'}</b>
            {answer.action ? ` · ${answer.action}` : ''}
          </span>
        </div>
      )}
      {answer.said ? <div className="msg--user">{answer.said}</div> : !decided && <div className="msg--user msg-answer__none">No answer</div>}
    </div>
  )
}
