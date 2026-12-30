import { renderToStaticMarkup } from 'react-dom/server'
import CalendarClient from '../CalendarClient'

jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }) }))
jest.mock('sileo', () => ({ sileo: {} }))

const block = (id: string, roomName: string) => ({
  id, date: '2027-03-10', reason: 'Sync: Airbnb', type: 'room' as const,
  propertyId: 'p1', roomId: id, roomName,
})

const render = (roomIdFilter: string) =>
  renderToStaticMarkup(
    <CalendarClient
      initialMonth="2027-03"
      today="2027-03-10"
      properties={[{ id: 'p1', title: 'Casa', hasRooms: true }]}
      rooms={[]}
      bookings={[]}
      blockedDates={[block('r1', 'Blue room'), block('r2', 'Green room')]}
      propertyIdFilter="p1"
      roomIdFilter={roomIdFilter}
    />,
  )

describe('CalendarClient room blocks', () => {
  it('names every blocked room in the all-rooms view, with the origin', () => {
    const html = render('')
    expect(html).toContain('Blue room · Airbnb')
    expect(html).toContain('Green room · Airbnb')
  })

  it('names the room that causes the block when a room is selected', () => {
    expect(render('r1')).toContain('Blue room · Airbnb')
  })
})
