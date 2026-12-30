import en from '../../../../messages/en.json'
import es from '../../../../messages/es.json'
import pt from '../../../../messages/pt.json'

// The page cannot know whether Resend accepted the email, so it must not announce one
describe('confirmation page wording', () => {
  it.each([
    ['en', en, /you will receive|we (have )?sent/i],
    ['es', es, /recibirás|recibirá|te hemos enviado/i],
    ['pt', pt, /receberá|vai receber|enviámos/i],
  ])('promises no email (%s)', (_locale, messages, promise) => {
    const copy = Object.values(messages.Guest.confirmation).join('\n')
    expect(copy).not.toMatch(promise)
  })
})
