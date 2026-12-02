import { useEffect, useState } from 'react'
import { loadPdf, renderThumb } from '../pdf/thumbs'

export interface PageBox {
  width: number
  height: number
}

export function useMergeThumbs(files: { id: string; bytes: Uint8Array }[]) {
  const key = files.map((file) => file.id).join('\n')
  const [urls, setUrls] = useState<Record<string, string[]>>({})
  const [boxes, setBoxes] = useState<Record<string, PageBox[]>>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (files.length === 0) {
      setUrls({})
      setBoxes({})
      setError(null)
      return
    }

    let cancelled = false
    const created: string[] = []
    const tasks = files.map((file) => ({ id: file.id, task: loadPdf(file.bytes) }))
    setError(null)

    const job = (async () => {
      const next: Record<string, string[]> = {}
      const measured: Record<string, PageBox[]> = {}
      for (const item of tasks) {
        const pdf = await item.task.promise
        if (cancelled) return
        next[item.id] = Array.from({ length: pdf.numPages }, () => '')
        measured[item.id] = Array.from({ length: pdf.numPages }, () => ({ width: 0, height: 0 }))
        setUrls({ ...next })
        setBoxes({ ...measured })
        for (let page = 1; page <= pdf.numPages; page += 1) {
          if (cancelled) return
          const shot = await renderThumb(pdf, page)
          if (cancelled) {
            URL.revokeObjectURL(shot.url)
            return
          }
          created.push(shot.url)
          const row = next[item.id]
          const boxRow = measured[item.id]
          if (!row || !boxRow) return
          row[page - 1] = shot.url
          boxRow[page - 1] = { width: shot.width, height: shot.height }
          setUrls({ ...next, [item.id]: row.slice() })
          setBoxes({ ...measured, [item.id]: boxRow.slice() })
        }
      }
    })()

    void job.catch((cause: unknown) => {
      console.error(cause)
      if (!cancelled) setError('No pude mostrar las miniaturas.')
    })

    return () => {
      cancelled = true
      created.forEach((url) => URL.revokeObjectURL(url))
      for (const item of tasks) void item.task.destroy()
    }
    // The file list identity is the id key. Bytes stay with that id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { urls, boxes, error }
}
