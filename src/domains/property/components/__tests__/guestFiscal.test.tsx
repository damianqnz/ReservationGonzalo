import { renderToStaticMarkup } from 'react-dom/server'
import type { ComponentProps } from 'react'
import type { UseFormReturn, FieldValues } from 'react-hook-form'
import en from '../../../../../messages/en.json'
import FiscalFields from '@/domains/invoicing/components/FiscalFields'
import { GuestModal } from '../PropertyDetailsClient'

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (ns: string) => (key: string) => {
    const value = `${ns}.${key}`
      .split('.')
      .reduce<unknown>((node, part) => (node && typeof node === 'object' && part in node ? (node as Record<string, unknown>)[part] : undefined), en)
    return typeof value === 'string' ? value : `${ns}.${key}`
  },
}))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('../PropertyMapWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('../PropertyGallery', () => ({ __esModule: true, default: () => null }))
jest.mock('sileo', () => ({ sileo: {} }))

const mockForm: {
  form?: UseFormReturn<FieldValues>
  submit?: () => Promise<void>
  onChange: Record<string, (event: unknown) => void>
} = { onChange: {} }

jest.mock('react-hook-form', () => {
  const actual = jest.requireActual('react-hook-form')
  return {
    ...actual,
    useForm: (options: unknown) => {
      const form = actual.useForm(options)
      mockForm.form = form
      return {
        ...form,
        register: (name: string, rules?: { onChange?: (event: unknown) => void }) => {
          if (rules?.onChange) mockForm.onChange[name] = rules.onChange
          return form.register(name, rules)
        },
        handleSubmit: (onValid: (values: unknown) => Promise<void>) => {
          const submit = form.handleSubmit(onValid)
          mockForm.submit = () => submit()
          return submit
        },
      }
    },
  }
})

const fiscalText = en.Property.guestForm.fiscal
const fields = ['name', 'taxNumber', 'address', 'postalCode', 'city', 'country']

type FiscalProps = ComponentProps<typeof FiscalFields>
const registration = (name: string) => ({ name, onChange: jest.fn(), onBlur: jest.fn(), ref: jest.fn() })

function renderFields(over: Partial<FiscalProps> = {}) {
  return renderToStaticMarkup(
    <FiscalFields
      enabled
      toggle={registration('wantsNif')}
      field={(name) => registration(`fiscal.${name}`)}
      countryOptions={<option value="PT">Portugal</option>}
      {...over}
    />,
  )
}

describe('FiscalFields', () => {
  it('shows only the optional checkbox until it is checked', () => {
    const html = renderFields({ enabled: false })
    expect(html).toContain(fiscalText.toggle)
    expect(html).toContain(fiscalText.hint)
    expect(html.match(/<input\b/g)).toHaveLength(1)
    expect(html).not.toContain('<select')
  })

  it('labels the six fields and requires only name, tax number and country', () => {
    const html = renderFields()
    for (const field of fields) {
      expect(html).toContain(`for="fiscal-${field}"`)
      const tag = new RegExp(`<(input|select)[^>]*id="fiscal-${field}"[^>]*>`).exec(html)?.[0]
      expect(tag).toBeDefined()
      expect(tag?.includes('aria-required="true"')).toBe(['name', 'taxNumber', 'country'].includes(field))
    }
  })

  it('stops typing the name at the InvoiceXpress limit of 100 characters', () => {
    expect(renderFields()).toMatch(/<input[^>]*id="fiscal-name"[^>]*maxLength="100"/)
  })

  it('ties each error to its field', () => {
    const html = renderFields({ errors: { taxNumber: { type: 'custom', message: 'Bad number' } } })
    expect(html).toMatch(/<input[^>]*id="fiscal-taxNumber"[^>]*aria-invalid="true"[^>]*aria-describedby="fiscal-taxNumber-error"/)
    expect(html).toContain('id="fiscal-taxNumber-error"')
    expect(html).toContain('Bad number')
    expect(html).not.toContain('fiscal-name-error')
  })
})

describe('GuestModal — fiscal block', () => {
  const fetchMock = jest.fn()

  beforeEach(() => {
    mockForm.onChange = {}
    fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ data: { id: 'b1' } }) })
    global.fetch = fetchMock as unknown as typeof fetch
    renderToStaticMarkup(
      <GuestModal
        property={{ id: 'p1' } as ComponentProps<typeof GuestModal>['property']}
        checkIn="2027-03-01"
        checkOut="2027-03-04"
        defaultAdults={2}
        defaultChildren={0}
        maxGuests={4}
        onClose={jest.fn()}
      />,
    )
    // A static render never mounts the form; without this RHF only reads back the default values.
    mockForm.form!.control._state.mount = true
    set({ guestName: 'Ana Silva', guestEmail: 'ana@example.com', acceptedTerms: true, acceptedPrivacy: true })
  })

  const set = (values: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(values)) mockForm.form!.setValue(name, value)
  }
  const toggle = (checked: boolean) => {
    set({ wantsNif: checked })
    mockForm.onChange.wantsNif({ target: { checked } })
  }
  const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body)

  it('is unchecked by default and sends no fiscal data', async () => {
    expect(mockForm.form!.getValues('wantsNif')).toBe(false)
    await mockForm.submit!()
    expect(sent()).not.toHaveProperty('fiscal')
  })

  it('prefills name and country from the guest fields', () => {
    set({ guestCountry: 'ES' })
    toggle(true)
    expect(mockForm.form!.getValues('fiscal.name')).toBe('Ana Silva')
    expect(mockForm.form!.getValues('fiscal.country')).toBe('ES')
  })

  it('keeps what the guest typed when checked again', () => {
    toggle(true)
    set({ 'fiscal.name': 'Acme Lda', 'fiscal.country': 'FR' })
    toggle(false)
    toggle(true)
    expect(mockForm.form!.getValues('fiscal.name')).toBe('Acme Lda')
    expect(mockForm.form!.getValues('fiscal.country')).toBe('FR')
  })

  it('sends the block when checked', async () => {
    toggle(true)
    set({ 'fiscal.taxNumber': 'PT 501 964 843' })
    await mockForm.submit!()
    expect(sent().fiscal).toEqual({
      name: 'Ana Silva', taxNumber: 'PT 501 964 843', address: '', postalCode: '', city: '', country: 'PT',
    })
  })

  it.each([
    ['missing', ''],
    ['invalid', '501964844'],
    ['leading zero', '000000000'],
  ])('does not submit with a %s NIF', async (_case, taxNumber) => {
    toggle(true)
    set({ 'fiscal.taxNumber': taxNumber })
    await mockForm.submit!()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports the fiscal error even while other fields are invalid', async () => {
    toggle(true)
    set({ acceptedTerms: false })
    await mockForm.submit!()
    expect(mockForm.form!.control._formState.errors).toHaveProperty('fiscal.taxNumber')
  })

  it('submits a fiscal name of 100 characters and not one of 101', async () => {
    toggle(true)
    set({ 'fiscal.taxNumber': '501964843', 'fiscal.name': 'a'.repeat(101) })
    await mockForm.submit!()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(mockForm.form!.control._formState.errors).toHaveProperty('fiscal.name.message', fiscalText.validation.tooLong)

    set({ 'fiscal.name': 'a'.repeat(100) })
    await mockForm.submit!()
    expect(sent().fiscal.name).toHaveLength(100)
  })

  it('submits a foreign tax number', async () => {
    toggle(true)
    set({ 'fiscal.taxNumber': 'ESB12345678', 'fiscal.country': 'ES' })
    await mockForm.submit!()
    expect(sent().fiscal.taxNumber).toBe('ESB12345678')
  })

  it('sends nothing fiscal after unchecking a filled, even invalid, block', async () => {
    toggle(true)
    set({ 'fiscal.taxNumber': '123', 'fiscal.city': 'Parede' })
    toggle(false)
    await mockForm.submit!()
    expect(sent()).not.toHaveProperty('fiscal')
  })
})
