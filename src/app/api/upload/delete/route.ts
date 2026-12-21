import { NextResponse } from 'next/server'
import { z } from 'zod'
import { assertImagePublicIdAccess, requireRole } from '@/shared/lib/authz'
import { deleteImage } from '@/shared/lib/cloudinary-server'

const bodySchema = z.object({
  publicId: z.string().min(1),
})

export async function DELETE(req: Request) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    const body = await req.json()
    const { publicId } = bodySchema.parse(body)

    const access = await assertImagePublicIdAccess(guard.user, publicId)
    if (!access.ok) return access.response

    await deleteImage(publicId)

    return NextResponse.json({ data: { success: true }, error: null })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { data: null, error: error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    console.error('[UPLOAD_DELETE]', error)
    return NextResponse.json(
      { data: null, error: 'Erro ao eliminar a imagem.' },
      { status: 500 }
    )
  }
}
