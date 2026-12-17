import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { favouriteGIF, listGIFs, removeGIF, shareGIF, type CommunityGIF, type UploadedImage } from '../api'
import { keys } from '../data/keys'
import { convertAndUpload, IMAGE_ACCEPT } from '../editor/images'
import { Alert, Button, Field, FilePicker, Input, Row, Text } from '../ui'
import { SearchTerms, searchTerms } from '../ui/SearchTerms'
import { GifDialog, GifGrid, GifPreview } from '../ui/GifLibrary'

const libraryQuery = {
  queryKey: keys.gifs,
  queryFn: () => listGIFs(),
  networkMode: 'always',
  gcTime: 0,
  staleTime: 0,
} as const

export function ShareGif({ image }: { image: UploadedImage }) {
  const [open, setOpen] = useState(false)
  const library = useQuery({ ...libraryQuery, enabled: false })
  if (library.data?.gifs.some((item) => item.id === image.id)) return null
  return (
    <>
      <Button variant="ghost" icon="image-plus" label="Add to community library" onClick={() => setOpen(true)} />
      {open && (
        <AddGif
          image={image}
          onClose={() => setOpen(false)}
          onAdded={() => {
            setOpen(false)
            void library.refetch()
          }}
        />
      )}
    </>
  )
}

function AddGif({ image, onClose, onAdded }: { image: UploadedImage; onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState('')
  const [tags, setTags] = useState('')
  const qc = useQueryClient()
  const add = useMutation({
    networkMode: 'always',
    mutationFn: () => shareGIF(image.id, name, searchTerms(tags).join(',')),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: keys.gifs })
      onAdded()
    },
  })
  return (
    <GifDialog title="Add to community library" onClose={onClose} busy={add.isPending}>
      <GifPreview src={image.url} />
      <Text>Everyone in this community can find and use this image as soon as you add it.</Text>
      <Field label="Name">
        <Input value={name} onChange={setName} maxLength={60} />
      </Field>
      <SearchTerms value={tags} onChange={setTags} />
      {add.error && <Alert tone="error">{add.error.message}</Alert>}
      <Row justify="end">
        <Button variant="ghost" disabled={add.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button busy={add.isPending} disabled={!name.trim()} onClick={() => add.mutate()}>
          Add to library
        </Button>
      </Row>
    </GifDialog>
  )
}

export function GifPicker({
  send,
  disabled,
  onPick,
  onClose,
}: {
  send?: boolean
  disabled?: boolean
  onPick: (gif: CommunityGIF) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const library = useQuery(libraryQuery)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(24)
  const [stars, setStars] = useState(false)
  const [adding, setAdding] = useState<UploadedImage>()
  const [removing, setRemoving] = useState<CommunityGIF>()
  const upload = useMutation({
    networkMode: 'always',
    mutationFn: (file: File) => convertAndUpload(file),
    onSuccess: setAdding,
  })
  const change = useMutation({
    networkMode: 'always',
    mutationFn: (gif: CommunityGIF) => (removing ? removeGIF(gif.id) : favouriteGIF(gif.id, !gif.favourite)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: keys.gifs })
      setRemoving(undefined)
    },
  })
  const busy = upload.isPending || change.isPending
  if (adding)
    return (
      <AddGif
        image={adding}
        onClose={() => setAdding(undefined)}
        onAdded={() => {
          setSearch('')
          setStars(false)
          setAdding(undefined)
        }}
      />
    )
  if (removing)
    return (
      <GifDialog title="Remove from community library?" busy={busy} onClose={() => setRemoving(undefined)}>
        <GifPreview src={removing.url} />
        <Text weight="bold">{removing.name}</Text>
        <Text>Existing posts, comments and messages will still show this image.</Text>
        {change.error && <Alert tone="error">{change.error.message}</Alert>}
        <Row justify="end">
          <Button variant="ghost" disabled={busy} onClick={() => setRemoving(undefined)}>
            Cancel
          </Button>
          <Button variant="danger" icon="trash" busy={busy} onClick={() => change.mutate(removing)}>
            Remove from library
          </Button>
        </Row>
      </GifDialog>
    )
  const words = search.trim().toLowerCase().split(/\s+/)
  const items = (library.data?.gifs ?? []).filter(
    (gif) => (!stars || gif.favourite) && words.every((w) => (gif.name + ' ' + gif.tags).toLowerCase().includes(w)),
  )
  const error = library.error ?? change.error ?? upload.error
  return (
    <GifDialog title="Community library" busy={busy} onClose={onClose}>
      {send && <Text variant="secondary">Choose an image to send it immediately.</Text>}
      <Input
        label="Search community library"
        placeholder="Search by name or search term"
        value={search}
        onChange={setSearch}
        maxLength={200}
      />
      <Row justify="between" align="center">
        <Button variant="ghost" icon={stars ? 'star-filled' : 'star'} pressed={stars} onClick={() => setStars(!stars)}>
          Favourites
        </Button>
        <FilePicker
          variant="secondary"
          accept={IMAGE_ACCEPT}
          label="Add to library"
          icon="plus"
          busy={upload.isPending}
          disabled={busy}
          onPick={([file]) => upload.mutate(file)}
        >
          Add to library
        </FilePicker>
      </Row>
      {error && <Alert tone="error">{error.message}</Alert>}
      {library.isPending ? (
        <Text>Loading images…</Text>
      ) : items.length ? (
        <GifGrid
          action={send ? 'Send' : 'Insert'}
          items={items.slice(0, limit)}
          busy={busy || !!disabled}
          onPick={onPick}
          onStar={(gif) => change.mutate(gif)}
          onRemove={(gif) => {
            change.reset()
            setRemoving(gif)
          }}
        />
      ) : (
        !error && (
          <Text variant="secondary">
            {search
              ? 'No matching images.'
              : stars
                ? 'Star an image to save it here.'
                : 'Add the first image for everyone in this community to use.'}
          </Text>
        )
      )}
      {items.length > limit && (
        <Button variant="secondary" onClick={() => setLimit(limit + 24)}>
          Show more
        </Button>
      )}
    </GifDialog>
  )
}
