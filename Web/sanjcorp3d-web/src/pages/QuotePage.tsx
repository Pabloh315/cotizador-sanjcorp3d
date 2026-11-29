import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowLeft, ArrowRight, Calculator, CheckCircle2, Download, MapPin, Plus, RotateCcw, Save, Search, ShoppingBag, Trash2, X } from 'lucide-react'
import { api } from '../api'
import type { BusinessSettings, Consumable, ConsumableUsage, ExtraMaterial, MaterialUsage, Printer, ProductCatalog, QuoteCalculation, QuoteRequest, QuoteSummary } from '../types'
import { Empty, ErrorMessage, Loading, PageHeader, SuccessMessage, money, number, weight } from '../ui'
import { confirmDialog } from '../confirm'

type BaseForm = { customer: string; customerPhone: string; projectName: string; address: string; latitude: number; longitude: number; printerId: number; hours: number; minutes: number; quantity: number; additionalManualCost: number; workExtraPercent: number; maintenancePercent: number; preparationPercent: number; laborPercent: number; wastePercent: number; overheadPercent: number; packagingCost: number; transportCost: number; profitMultiplier: number; notes: string }
const emptyForm: BaseForm = { customer: '', customerPhone: '', projectName: '', address: '', latitude: -17.7833, longitude: -63.1821, printerId: 0, hours: 0, minutes: 0, quantity: 1, additionalManualCost: 0, workExtraPercent: 0, maintenancePercent: 0, preparationPercent: 0, laborPercent: 0, wastePercent: 0, overheadPercent: 0, packagingCost: 0, transportCost: 0, profitMultiplier: 3, notes: '' }
type TrayForm = { enabled: boolean; totalTrays: number; piecesPerFullTray: number; allFull: boolean; partialTrayPieces: number; partialHours: number; partialMinutes: number }
const emptyTrayForm: TrayForm = { enabled: false, totalTrays: 2, piecesPerFullTray: 10, allFull: true, partialTrayPieces: 5, partialHours: 0, partialMinutes: 0 }
type AddressResult = { display_name: string; lat: string; lon: string }
type RouteInfo = { kilometers: number; cost: number; durationMinutes: number }
type OriginPoint = { latitude: number; longitude: number }
type MapDragState = { pointerId: number; startClientX: number; startClientY: number; startPointX: number; startPointY: number; moved: boolean }
type MapDragOffset = { x: number; y: number }
const mapZoom = 14
const tileSize = 256
const defaultMapCenter = { lat: -17.7833, lng: -63.1821 }
const deliveryCostPerKm = 3.20
const profitChoices = [
  { percentage: 50, multiplier: 1.5 },
  { percentage: 100, multiplier: 2 },
  { percentage: 150, multiplier: 2.5 },
  { percentage: 200, multiplier: 3 },
  { percentage: 250, multiplier: 3.5 },
  { percentage: 300, multiplier: 4 },
] as const
const supportedMultiplier = (value: number | undefined) => profitChoices.some(option => option.multiplier === value) ? value! : 3
const buildProfitOptions = (total: number) => profitChoices.map(option => {
  const price = Number((total * option.multiplier).toFixed(2))
  return { ...option, price, profit: Number((price - total).toFixed(2)) }
})
function SearchMatch({ text, query }: { text: string; query: string }) {
  const index = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase())
  if (index < 0 || !query) return <>{text}</>
  return <>{text.slice(0, index)}<mark>{text.slice(index, index + query.length)}</mark>{text.slice(index + query.length)}</>
}
const quoteWizardSteps = [
  { title: 'Proyecto', description: 'Cliente, pieza, impresora, tiempo y entrega.' },
  { title: 'Consumibles', description: 'Filamentos o resinas que se usaran en la impresion.' },
  { title: 'Materiales', description: 'Materiales extra, acabados y observaciones.' },
  { title: 'Precio', description: 'Multiplicador, empaque y transporte.' },
] as const

function latLngToPoint(lat: number, lng: number, zoom = mapZoom) {
  const scale = tileSize * 2 ** zoom
  const sinLat = Math.sin(lat * Math.PI / 180)
  return {
    x: (lng + 180) / 360 * scale,
    y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale,
  }
}

function pointToLatLng(x: number, y: number, zoom = mapZoom) {
  const scale = tileSize * 2 ** zoom
  const lng = x / scale * 360 - 180
  const n = Math.PI - 2 * Math.PI * y / scale
  const lat = 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
  return { lat, lng }
}

function mapTiles(lat: number, lng: number, width: number, height: number) {
  const center = latLngToPoint(lat, lng)
  const startX = center.x - width / 2
  const startY = center.y - height / 2
  const firstTileX = Math.floor(startX / tileSize)
  const firstTileY = Math.floor(startY / tileSize)
  const lastTileX = Math.floor((startX + width) / tileSize)
  const lastTileY = Math.floor((startY + height) / tileSize)
  const tiles: Array<{ x: number; y: number; left: number; top: number; url: string }> = []
  for (let x = firstTileX; x <= lastTileX; x += 1) {
    for (let y = firstTileY; y <= lastTileY; y += 1) {
      tiles.push({ x, y, left: x * tileSize - startX, top: y * tileSize - startY, url: `https://tile.openstreetmap.org/${mapZoom}/${x}/${y}.png` })
    }
  }
  return { tiles, startX, startY }
}

export function QuotePage({ canWrite }: { canWrite: boolean }) {
  const [printers, setPrinters] = useState<Printer[]>([])
  const [consumables, setConsumables] = useState<Consumable[]>([])
  const [materials, setMaterials] = useState<ExtraMaterial[]>([])
  const [products, setProducts] = useState<ProductCatalog[]>([])
  const [selectedProduct, setSelectedProduct] = useState('')
  const [customPrice, setCustomPrice] = useState(0)
  const [settings, setSettings] = useState<BusinessSettings>()
  const [form, setForm] = useState<BaseForm>(emptyForm)
  const [consumableLines, setConsumableLines] = useState<ConsumableUsage[]>([])
  const [materialLines, setMaterialLines] = useState<MaterialUsage[]>([])
  const [selectedConsumable, setSelectedConsumable] = useState(0)
  const [grams, setGrams] = useState(0)
  const [partialGrams, setPartialGrams] = useState(0)
  const [tray, setTray] = useState<TrayForm>(emptyTrayForm)
  const [selectedMaterial, setSelectedMaterial] = useState(0)
  const [materialQuantity, setMaterialQuantity] = useState(1)
  const [calculation, setCalculation] = useState<QuoteCalculation>()
  const [saved, setSaved] = useState<QuoteSummary>()
  const [loadedFrom, setLoadedFrom] = useState<{ id: number; orderCode: string }>()
  const [sold, setSold] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [searchResults, setSearchResults] = useState<QuoteSummary[]>([])
  const [searching, setSearching] = useState(false)
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [addressResults, setAddressResults] = useState<AddressResult[]>([])
  const [addressBusy, setAddressBusy] = useState(false)
  const [originPoint, setOriginPoint] = useState<OriginPoint>()
  const [routeInfo, setRouteInfo] = useState<RouteInfo>()
  const [routeBusy, setRouteBusy] = useState(false)
  const [mapDrag, setMapDrag] = useState<MapDragState | null>(null)
  const [mapOffset, setMapOffset] = useState<MapDragOffset>({ x: 0, y: 0 })
  const [wizardStep, setWizardStep] = useState(0)

  useEffect(() => {
    Promise.all([api.printers(), api.consumables(), api.materials(), api.settings()])
      .then(([printerItems, consumableItems, materialItems, configuration]) => {
        const availablePrinters = printerItems.filter(x => x.active)
        setPrinters(availablePrinters); setConsumables(consumableItems); setMaterials(materialItems); setSettings(configuration)
        const configuredMultiplier = supportedMultiplier(configuration.defaultProfitMultiplier)
        setForm(current => ({ ...current, printerId: availablePrinters[0]?.id ?? 0, profitMultiplier: configuredMultiplier, maintenancePercent: configuration.maintenancePercent, preparationPercent: configuration.preparationPercent, laborPercent: configuration.laborPercent, wastePercent: configuration.wastePercent, overheadPercent: configuration.overheadPercent, packagingCost: configuration.packagingCost, transportCost: 0 }))
        setSelectedConsumable(consumableItems.find(x => x.isDefault)?.id ?? consumableItems[0]?.id ?? 0)
        setSelectedMaterial(materialItems[0]?.id ?? 0)
      })
      .catch(reason => setError((reason as Error).message)).finally(() => setLoading(false))
    api.products().then(setProducts).catch(() => setProducts([]))
  }, [])
  useEffect(() => {
    if (!searchOpen) return
    searchInputRef.current?.focus()
    const term = searchText.trim()
    setActiveSearchIndex(-1)
    if (term.length < 2) { setSearchResults([]); setSearching(false); return }
    let cancelled = false
    setSearchResults([])
    setSearching(true)
    const timer = window.setTimeout(() => {
      api.quotes({ search: term, take: 12 })
        .then(items => { if (!cancelled) setSearchResults(items) })
        .catch(reason => { if (!cancelled) setError((reason as Error).message) })
        .finally(() => { if (!cancelled) setSearching(false) })
    }, 250)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [searchOpen, searchText])
  const consumableById = useMemo(() => new Map(consumables.map(x => [x.id, x])), [consumables])
  const materialById = useMemo(() => new Map(materials.map(x => [x.id, x])), [materials])
  const selectedPrinter = useMemo(() => printers.find(x => x.id === form.printerId), [printers, form.printerId])
  const mapData = useMemo(() => mapTiles(form.latitude || defaultMapCenter.lat, form.longitude || defaultMapCenter.lng, 640, 260), [form.latitude, form.longitude])
  const wizardProgress = ((wizardStep + 1) / quoteWizardSteps.length) * 100
  const fullTrayCount = tray.enabled ? Math.max(0, tray.totalTrays - (tray.allFull ? 0 : 1)) : 0
  const quotedQuantity = tray.enabled
    ? fullTrayCount * Math.max(1, tray.piecesPerFullTray) + (tray.allFull ? 0 : Math.max(0, tray.partialTrayPieces))
    : form.quantity
  const fullTrayHours = form.hours + form.minutes / 60
  const partialTrayHours = tray.partialHours + tray.partialMinutes / 60
  const totalPrintHours = tray.enabled
    ? fullTrayCount * fullTrayHours + (tray.allFull ? 0 : partialTrayHours)
    : fullTrayHours * form.quantity

  function totalConsumableGrams(line: ConsumableUsage) {
    return tray.enabled
      ? line.grams * fullTrayCount + (tray.allFull ? 0 : line.partialTrayGrams ?? 0)
      : line.grams * form.quantity
  }

  function beginRevision() {
    if (saved) setLoadedFrom({ id: saved.id, orderCode: saved.orderCode })
    setSaved(undefined); setSold(false); setSuccess('')
  }
  function invalidate() { setCalculation(undefined); setCustomPrice(0); beginRevision() }
  function update<K extends keyof BaseForm>(key: K, value: BaseForm[K]) { setForm(current => ({ ...current, [key]: value })); invalidate() }
  function updateTray<K extends keyof TrayForm>(key: K, value: TrayForm[K]) { setTray(current => ({ ...current, [key]: value })); invalidate() }
  function setTrayMode(enabled: boolean) {
    const clearedConsumables = tray.enabled !== enabled && consumableLines.length > 0
    setTray(current => ({ ...current, enabled }))
    if (clearedConsumables) setConsumableLines([])
    setPartialGrams(0)
    invalidate()
    if (clearedConsumables) setSuccess('Cambió el modo de producción. Vuelve a ingresar los gramos para evitar mezclar gramos por pieza con gramos por bandeja.')
  }
  function updateLocation(latitude: number, longitude: number, address = form.address) { setForm(current => ({ ...current, latitude, longitude, address })); setRouteInfo(undefined); invalidate() }
  function addConsumable() {
    const item = consumableById.get(selectedConsumable)
    if (!item || grams <= 0) { setError(`Selecciona un consumible e indica los gramos ${tray.enabled ? 'de una bandeja llena' : 'por pieza'}.`); return }
    if (tray.enabled && !tray.allFull && partialGrams <= 0) { setError('Indica los gramos que usará la bandeja parcial.'); return }
    if ((item.stockGrams ?? item.stockQuantity * 1000) <= 0) { setError(`No hay existencia de ${item.name} - ${item.material} - ${item.color}. Actualiza su inventario primero.`); return }
    setConsumableLines(current => [...current, { consumableId: item.id, grams, partialTrayGrams: tray.enabled && !tray.allFull ? partialGrams : undefined }]); setGrams(0); setPartialGrams(0); setError(''); invalidate()
  }

  function addMaterial() {
    if (!materialById.has(selectedMaterial) || materialQuantity <= 0) { setError('Selecciona un material e indica una cantidad mayor que cero.'); return }
    setMaterialLines(current => [...current, { materialId: selectedMaterial, quantity: materialQuantity }]); setMaterialQuantity(1); setError(''); invalidate()
  }

  async function searchAddress() {
    const query = form.address.trim()
    if (!query) { setError('Escribe una direccion para buscarla en el mapa.'); return }
    setAddressBusy(true); setError('')
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&addressdetails=1&q=${encodeURIComponent(query)}`, { headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error('No se pudo buscar la direccion.')
      const results = await response.json() as AddressResult[]
      setAddressResults(results)
      if (results[0]) updateLocation(Number(results[0].lat), Number(results[0].lon), results[0].display_name)
      else setError('No encontre esa direccion. Puedes mover el pin manualmente en el mapa.')
    } catch (reason) { setError((reason as Error).message) }
    finally { setAddressBusy(false) }
  }

  function requestCurrentLocationForRoute() {
    if (!navigator.geolocation) { setError('Tu navegador no permite obtener ubicacion.'); return }
    setRouteBusy(true); setError('')
    navigator.geolocation.getCurrentPosition(
      position => {
        const origin = { latitude: position.coords.latitude, longitude: position.coords.longitude }
        setOriginPoint(origin)
        void calculateRoute(origin)
      },
      () => { setRouteBusy(false); setError('No pude obtener tu ubicacion. Revisa los permisos del navegador.') },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    )
  }

  async function calculateRoute(origin = originPoint) {
    if (!origin) { requestCurrentLocationForRoute(); return }
    setRouteBusy(true); setError('')
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${origin.longitude},${origin.latitude};${form.longitude},${form.latitude}?overview=false&alternatives=false&steps=false`
      const response = await fetch(url, { headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error('No se pudo calcular la ruta por recorrido.')
      const payload = await response.json() as { routes?: Array<{ distance: number; duration: number }> }
      const route = payload.routes?.[0]
      if (!route) throw new Error('No encontre una ruta disponible hasta esa ubicacion.')
      const kilometers = Number((route.distance / 1000).toFixed(2))
      const cost = Number((kilometers * deliveryCostPerKm).toFixed(2))
      const durationMinutes = Number((route.duration / 60).toFixed(0))
      setRouteInfo({ kilometers, cost, durationMinutes })
      update('transportCost', cost)
      setSuccess(`Transporte calculado: ${kilometers} km por recorrido, ${cost.toFixed(2)} Bs.`)
    } catch (reason) { setError((reason as Error).message) }
    finally { setRouteBusy(false) }
  }
  function moveMapPin(clientX: number, clientY: number, target: HTMLDivElement) {
    const rect = target.getBoundingClientRect()
    const x = mapData.startX + clientX - rect.left
    const y = mapData.startY + clientY - rect.top
    const next = pointToLatLng(x, y)
    updateLocation(Number(next.lat.toFixed(6)), Number(next.lng.toFixed(6)))
  }
  function startMapDrag(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault()
    const center = latLngToPoint(form.latitude || defaultMapCenter.lat, form.longitude || defaultMapCenter.lng)
    event.currentTarget.setPointerCapture(event.pointerId)
    setMapDrag({ pointerId: event.pointerId, startClientX: event.clientX, startClientY: event.clientY, startPointX: center.x, startPointY: center.y, moved: false })
  }
  function dragMap(event: PointerEvent<HTMLDivElement>) {
    if (!mapDrag || mapDrag.pointerId !== event.pointerId) return
    const dx = event.clientX - mapDrag.startClientX
    const dy = event.clientY - mapDrag.startClientY
    const moved = mapDrag.moved || Math.abs(dx) > 3 || Math.abs(dy) > 3
    if (!moved) return
    setMapOffset({ x: dx, y: dy })
    setMapDrag(current => current && current.pointerId === event.pointerId ? { ...current, moved: true } : current)
  }
  function finishMapDrag(event: PointerEvent<HTMLDivElement>) {
    if (!mapDrag || mapDrag.pointerId !== event.pointerId) return
    if (mapDrag.moved) {
      const dx = event.clientX - mapDrag.startClientX
      const dy = event.clientY - mapDrag.startClientY
      const next = pointToLatLng(mapDrag.startPointX - dx, mapDrag.startPointY - dy)
      updateLocation(Number(next.lat.toFixed(6)), Number(next.lng.toFixed(6)))
    } else {
      moveMapPin(event.clientX, event.clientY, event.currentTarget)
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    setMapDrag(null)
    setMapOffset({ x: 0, y: 0 })
  }

  function request(): QuoteRequest {
    const locationNotes = form.address.trim() ? `Direccion: ${form.address.trim()}\nUbicacion: ${form.latitude.toFixed(6)}, ${form.longitude.toFixed(6)}\nMapa: https://www.openstreetmap.org/?mlat=${form.latitude.toFixed(6)}&mlon=${form.longitude.toFixed(6)}#map=17/${form.latitude.toFixed(6)}/${form.longitude.toFixed(6)}` : ''
    const quoteNotes = [locationNotes, form.notes].filter(Boolean).join('\n\n')
    const trayPlan = tray.enabled ? {
      fullTrayCount,
      piecesPerFullTray: tray.piecesPerFullTray,
      fullTrayPrintHours: fullTrayHours,
      partialTrayPieces: tray.allFull ? 0 : tray.partialTrayPieces,
      partialTrayPrintHours: tray.allFull ? 0 : partialTrayHours,
    } : undefined
    return { customer: form.customer, customerPhone: form.customerPhone, projectName: form.projectName, productName: selectedProduct, printerId: form.printerId, printHours: fullTrayHours, quantity: quotedQuantity, additionalManualCost: 0, profitMultiplier: Math.max(1, form.profitMultiplier), notes: quoteNotes, consumables: consumableLines, materials: materialLines, maintenancePercent: form.maintenancePercent, preparationPercent: form.preparationPercent, laborPercent: form.laborPercent, wastePercent: form.wastePercent, overheadPercent: form.overheadPercent, packagingCost: form.packagingCost, transportCost: form.transportCost, trayPlan }
  }
  async function calculate() {
    setBusy(true); setError(''); setSuccess('')
    try { setCalculation(await api.calculateQuote(request())) }
    catch (reason) { setError((reason as Error).message) }
    finally { setBusy(false) }
  }

  function selectProfitOption(multiplier: number, price: number) {
    beginRevision()
    setForm(current => ({ ...current, profitMultiplier: multiplier }))
    setCustomPrice(0)
    setCalculation(current => current ? { ...current, recommendedPrice: price, profitAmount: Number((price - current.subtotal).toFixed(2)) } : current)
  }

  function setManualPrice(price: number) {
    beginRevision()
    setCustomPrice(Math.max(0, price))
  }

  function resetManualPrice() {
    beginRevision()
    setCustomPrice(0)
    setSuccess('Se eliminó el precio manual. La cotización volvió al precio calculado.')
  }

  async function save() {
    if (!form.customerPhone.trim()) { setError('Escribe el celular del cliente antes de guardar.'); return }
    setBusy(true); setError(''); setSuccess('')
    try {
      const payload = request()
      const [result, totals] = await Promise.all([api.createQuote(payload), api.calculateQuote(payload)])
      const finalPrice = customPrice > 0 ? (await api.updateQuotePrice(result.id, customPrice)).recommendedPrice : result.recommendedPrice
      setSaved({ ...result, recommendedPrice: finalPrice }); setCalculation(totals); setLoadedFrom(undefined); setSuccess(`Cotizacion ${result.orderCode} guardada como un registro nuevo.`)
    } catch (reason) { setError((reason as Error).message) }
    finally { setBusy(false) }
  }

  async function confirmSale() {
    if (!saved) return
    if (!await confirmDialog({ title: 'Confirmar venta', message: 'Se registrar la venta y se descontar el filamento del inventario.', highlight: `${saved.orderCode} - ${money(saved.recommendedPrice, settings?.currencySymbol)}`, confirmLabel: 'S, confirmar', variant: 'success' })) return
    setBusy(true); setError('')
    try { await api.confirmSale(saved.id); setSold(true); setSuccess('Venta confirmada y filamento descontado del inventario.'); window.dispatchEvent(new Event('inventory-changed')) }
    catch (reason) { setError((reason as Error).message) }
    finally { setBusy(false) }
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault(); setActiveSearchIndex(current => Math.min(current + 1, searchResults.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault(); setActiveSearchIndex(current => Math.max(current - 1, 0))
    } else if (event.key === 'Enter' && searchResults.length > 0) {
      event.preventDefault(); void loadExisting(searchResults[activeSearchIndex >= 0 ? activeSearchIndex : 0].id)
    } else if (event.key === 'Escape') {
      setSearchOpen(false)
    }
  }

  async function loadExisting(id: number) {
    setBusy(true); setError('')
    try {
      const source = await api.quote(id)
      const loadedFullHours = source.usesTrays ? source.fullTrayPrintHours : source.printHours
      const totalMinutes = Math.round(loadedFullHours * 60)
      const partialMinutes = Math.round((source.partialTrayPrintHours ?? 0) * 60)
      const loadedTotalPrintHours = source.usesTrays
        ? source.fullTrayCount * source.fullTrayPrintHours + (source.partialTrayPieces > 0 ? source.partialTrayPrintHours : 0)
        : source.printHours * source.quantity
      const printer = printers.find(item => item.name === source.printerName)
      const loadedMultiplier = supportedMultiplier(source.profitMultiplier)
      const calculatedPrice = Number((source.subtotal * loadedMultiplier).toFixed(2))
      const loadedManualPrice = Math.abs(source.recommendedPrice - calculatedPrice) > 0.009 ? source.recommendedPrice : 0
      setForm({ customer: source.customer, customerPhone: source.customerPhone ?? '', projectName: source.projectName, address: '', latitude: defaultMapCenter.lat, longitude: defaultMapCenter.lng, printerId: printer?.id ?? printers[0]?.id ?? 0, hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60, quantity: source.quantity, additionalManualCost: 0, workExtraPercent: 0, maintenancePercent: settings?.maintenancePercent ?? 6, preparationPercent: settings?.preparationPercent ?? 10, laborPercent: settings?.laborPercent ?? 20, wastePercent: settings?.wastePercent ?? 7, overheadPercent: settings?.overheadPercent ?? 5, packagingCost: settings?.packagingCost ?? 0, transportCost: 0, profitMultiplier: loadedMultiplier, notes: source.notes })
      setTray({ enabled: source.usesTrays, totalTrays: source.usesTrays ? source.fullTrayCount + (source.partialTrayPieces > 0 ? 1 : 0) : 2, piecesPerFullTray: source.piecesPerFullTray || 10, allFull: source.partialTrayPieces <= 0, partialTrayPieces: source.partialTrayPieces || Math.max(1, Math.floor((source.piecesPerFullTray || 10) / 2)), partialHours: Math.floor(partialMinutes / 60), partialMinutes: partialMinutes % 60 })
      setSelectedProduct(source.productName ?? '')
      setConsumableLines(source.consumables.filter(line => consumableById.has(line.legacyConsumableId)).map(line => ({ consumableId: line.legacyConsumableId, grams: source.usesTrays ? line.fullTrayGrams : line.grams, partialTrayGrams: source.usesTrays && source.partialTrayPieces > 0 ? line.partialTrayGrams : undefined })))
      setMaterialLines(source.materials.filter(line => materialById.has(line.legacyMaterialId)).map(line => ({ materialId: line.legacyMaterialId, quantity: line.quantity })))
      setCalculation({ totalWeight: source.totalWeight, materialCost: source.materialCost, energyConsumptionKwh: (printer?.powerWatts ?? 0) / 1000 * loadedTotalPrintHours, electricityCost: source.electricityCost, maintenanceCost: source.maintenanceCost, preparationCost: 0, laborCost: source.laborCost, wasteCost: 0, overheadCost: source.functionalSurcharge, packagingCost: 0, transportCost: 0, additionalCost: source.additionalCost, subtotal: source.subtotal, profitAmount: Number((calculatedPrice - source.subtotal).toFixed(2)), taxAmount: source.taxAmount, recommendedPrice: calculatedPrice, profitOptions: buildProfitOptions(source.subtotal) })
      setCustomPrice(loadedManualPrice); setSaved(undefined); setLoadedFrom({ id: source.id, orderCode: source.orderCode }); setSold(false); setSearchOpen(false)
      setWizardStep(0)
      setSuccess(`Datos de ${source.orderCode} cargados como una nueva cotizacion. Puedes modificarlos antes de guardar.`)
    } catch (reason) { setError((reason as Error).message) }
    finally { setBusy(false) }
  }

  function clear() {
    setForm({ ...emptyForm, printerId: printers[0]?.id ?? 0, profitMultiplier: supportedMultiplier(settings?.defaultProfitMultiplier), maintenancePercent: settings?.maintenancePercent ?? 6, preparationPercent: settings?.preparationPercent ?? 10, laborPercent: settings?.laborPercent ?? 20, wastePercent: settings?.wastePercent ?? 7, overheadPercent: settings?.overheadPercent ?? 5, packagingCost: settings?.packagingCost ?? 0, transportCost: 0 })
    setTray(emptyTrayForm); setPartialGrams(0); setConsumableLines([]); setMaterialLines([]); setCalculation(undefined); setSaved(undefined); setLoadedFrom(undefined); setSold(false); setSelectedProduct(''); setCustomPrice(0); setError(''); setSuccess('')
    setWizardStep(0)
  }

  if (loading) return <Loading label="Cargando catalogos" />
  if (!canWrite) return <><PageHeader eyebrow="COTIZADOR" title="Nueva cotizacion" description="Clculo de costos y precio recomendado." /><div className="panel locked-panel"><h2>Acceso de consulta</h2><p>Tu rol puede revisar el historial, pero no crear cotizaciones. Solicita al administrador el rol Ventas si necesitas esta funcin.</p></div></>

  return <>
    <PageHeader eyebrow="COTIZADOR 3D" title="Nueva cotizacion" description="Registra los datos de impresin, combina consumibles y obtn el precio con la frmula original." actions={<button className="secondary" onClick={() => setSearchOpen(value => !value)}><Search size={17} />Buscar cotización o venta</button>} />
    <ErrorMessage error={error} /><SuccessMessage message={success} />
    {loadedFrom && <div className="revision-banner"><div><strong>Cotización base: {loadedFrom.orderCode}</strong><span>Estás preparando una nueva cotización. Al guardar se creará otro código y el registro original no será modificado.</span></div><button type="button" className="ghost" onClick={clear}>Cancelar y limpiar</button></div>}
    {searchOpen && <section className="panel quote-search-panel"><div className="section-title"><div><p className="eyebrow">BÚSQUEDA RÁPIDA</p><h2>Encuentra una cotización</h2></div><button className="icon ghost" onClick={() => setSearchOpen(false)} aria-label="Cerrar buscador"><X size={18} /></button></div><div className="google-quote-search"><Search className="google-search-icon" size={20} /><input ref={searchInputRef} value={searchText} onChange={event => setSearchText(event.target.value)} onKeyDown={handleSearchKeyDown} placeholder="Busca por código, cliente o proyecto" role="combobox" aria-expanded={searchResults.length > 0} aria-controls="quote-search-suggestions" aria-activedescendant={activeSearchIndex >= 0 ? `quote-suggestion-${searchResults[activeSearchIndex]?.id}` : undefined} autoComplete="off" />{searching ? <span className="searching-dot" aria-label="Buscando" /> : searchText && <button type="button" className="google-search-clear" onClick={() => { setSearchText(''); searchInputRef.current?.focus() }} aria-label="Limpiar búsqueda"><X size={17} /></button>}</div>{searchText.trim().length < 2 ? <p className="search-guidance">Escribe al menos dos caracteres. Puedes usar el código, el nombre del cliente o el proyecto.</p> : !searching && searchResults.length === 0 ? <Empty>No se encontraron cotizaciones con “{searchText.trim()}”.</Empty> : <div className="google-suggestions" id="quote-search-suggestions" role="listbox">{searchResults.map((item, index) => <button type="button" id={`quote-suggestion-${item.id}`} role="option" aria-selected={index === activeSearchIndex} className={index === activeSearchIndex ? 'active' : ''} key={item.id} onMouseEnter={() => setActiveSearchIndex(index)} onClick={() => void loadExisting(item.id)}><Search size={16} /><div><strong><SearchMatch text={item.orderCode} query={searchText.trim()} /></strong><span><SearchMatch text={item.customer} query={searchText.trim()} /> · <SearchMatch text={item.projectName} query={searchText.trim()} /></span><small>{item.soldAtUtc ? 'Venta confirmada' : 'Cotización pendiente'} · {money(item.recommendedPrice, settings?.currencySymbol)}</small></div><span className="suggestion-action">Cargar como nueva</span></button>)}</div>}</section>}
    {printers.length === 0 ? <div className="alert error">Registra al menos una impresora disponible antes de cotizar.</div> : null}
    {consumables.length === 0 ? <div className="alert error">Necesitas al menos un consumible activo antes de cotizar.</div> : null}
    <div className="quote-layout">
      <div className="form-stack">
        <div className="wizard-shell">
          <div className="wizard-topline">
            <div>
              <p className="eyebrow">PASO {wizardStep + 1} DE {quoteWizardSteps.length}</p>
              <h2>{quoteWizardSteps[wizardStep].title}</h2>
              <span>{quoteWizardSteps[wizardStep].description}</span>
            </div>
          </div>
          <div className="wizard-progress" aria-hidden="true"><span style={{ width: `${wizardProgress}%` }} /></div>
          <div className="wizard-steps" aria-label="Pasos del cotizador personalizado">
            {quoteWizardSteps.map((step, index) => <button type="button" key={step.title} className={index === wizardStep ? 'active' : ''} onClick={() => setWizardStep(index)}><span>{index + 1}</span>{step.title}</button>)}
          </div>
        </div>

        {wizardStep === 0 && <section className="panel">
          <div className="section-title"><div><span className="step">01</span><h2>Proyecto e impresin</h2></div></div>
          <div className="form-grid two">
            <label>Cliente<input value={form.customer} onChange={e => update('customer', e.target.value)} placeholder="Nombre del cliente" /></label>
            <label>Celular del cliente <small>(solo al guardar)</small><input value={form.customerPhone} onChange={e => update('customerPhone', e.target.value)} placeholder="70000000" inputMode="tel" /></label>
            <label>Pieza o proyecto<input value={form.projectName} onChange={e => update('projectName', e.target.value)} placeholder="Ej. Soporte personalizado" /></label>
            <label>Producto a la venta<select value={selectedProduct} onChange={e => { setSelectedProduct(e.target.value); invalidate() }}><option value="">Producto personalizado</option>{products.map(item => <option key={item.id} value={item.name}>{item.name}</option>)}</select></label>
            <label className="span-2">Impresora<select value={form.printerId} onChange={e => update('printerId', Number(e.target.value))}>{printers.map(x => <option key={x.id} value={x.id}>{x.name} - {x.status} - {x.buildX}x{x.buildY}x{x.buildZ} mm - {x.colorCount ?? 1} color{(x.colorCount ?? 1) === 1 ? '' : 'es'}</option>)}</select></label>
            <label className="span-2 tray-mode-toggle"><input type="checkbox" checked={tray.enabled} onChange={e => setTrayMode(e.target.checked)} /><span><strong>¿Se imprimirán varias bandejas?</strong><small>Actívalo cuando la producción se reparta en dos o más camas de impresión.</small></span></label>
            {!tray.enabled && <>
              <label>Horas por pieza<input type="number" min="0" step="1" value={form.hours} onChange={e => update('hours', Number(e.target.value))} /></label>
              <label>Minutos por pieza<input type="number" min="0" max="59" step="1" value={form.minutes} onChange={e => update('minutes', Number(e.target.value))} /></label>
              <label>Cantidad de piezas<input type="number" min="1" step="1" value={form.quantity} onChange={e => update('quantity', Number(e.target.value))} /></label>
            </>}
          </div>
          {tray.enabled && <div className="tray-planner">
            <div className="tray-planner-heading"><div><p className="eyebrow">PLAN DE BANDEJAS</p><h3>Una bandeja base y sus repeticiones</h3></div><strong>{quotedQuantity} piezas</strong></div>
            <div className="form-grid three">
              <label>Total de bandejas<input type="number" min="2" step="1" value={tray.totalTrays} onChange={e => updateTray('totalTrays', Math.max(2, Number(e.target.value)))} /></label>
              <label>Capacidad por bandeja<input type="number" min="1" step="1" value={tray.piecesPerFullTray} onChange={e => updateTray('piecesPerFullTray', Math.max(1, Number(e.target.value)))} /></label>
              <label>Piezas totales<input readOnly value={quotedQuantity} /></label>
              <label>Horas de una bandeja llena<input type="number" min="0" step="1" value={form.hours} onChange={e => update('hours', Number(e.target.value))} /></label>
              <label>Minutos de una bandeja llena<input type="number" min="0" max="59" step="1" value={form.minutes} onChange={e => update('minutes', Number(e.target.value))} /></label>
              <label className="tray-all-full"><input type="checkbox" checked={tray.allFull} onChange={e => updateTray('allFull', e.target.checked)} />Todas las bandejas estarán llenas</label>
              {!tray.allFull && <>
                <label>Piezas en la última bandeja<input type="number" min="1" max={Math.max(1, tray.piecesPerFullTray - 1)} step="1" value={tray.partialTrayPieces} onChange={e => updateTray('partialTrayPieces', Number(e.target.value))} /></label>
                <label>Horas de la bandeja parcial<input type="number" min="0" step="1" value={tray.partialHours} onChange={e => updateTray('partialHours', Number(e.target.value))} /></label>
                <label>Minutos de la bandeja parcial<input type="number" min="0" max="59" step="1" value={tray.partialMinutes} onChange={e => updateTray('partialMinutes', Number(e.target.value))} /></label>
              </>}
            </div>
            <div className="tray-plan-summary"><strong>{fullTrayCount} bandeja{fullTrayCount === 1 ? '' : 's'} llena{fullTrayCount === 1 ? '' : 's'} × {tray.piecesPerFullTray} piezas</strong>{!tray.allFull && <span>+ 1 bandeja parcial × {tray.partialTrayPieces} piezas</span>}<small>Tiempo total estimado: {number(totalPrintHours)} horas en {tray.totalTrays} corridas.</small></div>
          </div>}
          <div className="location-picker">
            <div className="location-header"><div><p className="eyebrow">ENTREGA</p><h3>Direccion y ubicacion</h3></div><span>{form.latitude.toFixed(5)}, {form.longitude.toFixed(5)}</span></div>
            <div className="inline-form location-search">
              <label className="search-field"><Search size={17} /><input value={form.address} onChange={e => update('address', e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void searchAddress() } }} placeholder="Buscar direccion, zona o referencia" /></label>
              <button type="button" className="secondary" disabled={addressBusy} onClick={searchAddress}>{addressBusy ? 'Buscando' : 'Buscar'}</button>
            </div>
            {addressResults.length > 0 && <div className="address-results">{addressResults.map(item => <button type="button" key={`${item.lat}-${item.lon}`} onClick={() => updateLocation(Number(item.lat), Number(item.lon), item.display_name)}>{item.display_name}</button>)}</div>}
            <div className={`mini-map ${mapDrag ? 'dragging' : ''}`} role="button" tabIndex={0} onPointerDown={startMapDrag} onPointerMove={dragMap} onPointerUp={finishMapDrag} onPointerCancel={finishMapDrag} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault() } }} aria-label="Mapa para marcar la ubicacion de entrega">
              {mapData.tiles.map(tile => <img key={`${tile.x}-${tile.y}`} src={tile.url} alt="" style={{ left: tile.left, top: tile.top, transform: `translate(${mapOffset.x}px, ${mapOffset.y}px)` }} draggable={false} />)}
              <div className="map-pin"><MapPin size={30} fill="currentColor" /></div>
              <span className="map-hint">Manten clic y arrastra el mapa para panear; suelta para fijar</span>
            </div>
            <div className="route-tools">
              <button type="button" className="secondary" disabled={routeBusy} onClick={requestCurrentLocationForRoute}>Usar mi ubicacion y calcular ruta</button>
              <button type="button" className="ghost" disabled={routeBusy || !originPoint} onClick={() => void calculateRoute()}>{routeBusy ? 'Calculando' : 'Recalcular ruta'}</button>
            </div>
            {routeInfo && <div className="route-summary"><div><span>Recorrido</span><strong>{routeInfo.kilometers.toFixed(2)} km</strong></div><div><span>Tiempo estimado</span><strong>{routeInfo.durationMinutes} min</strong></div><div><span>Transporte</span><strong>{money(routeInfo.cost, settings?.currencySymbol)}</strong></div><small>{deliveryCostPerKm.toFixed(2)} Bs por kilometro recorrido</small></div>}
          </div>
        </section>}

        {wizardStep === 1 && <section className="panel">
          <div className="section-title"><div><span className="step">02</span><h2>Filamentos y resinas</h2></div></div>
          <div className="inline-form consumable-picker">
            <label>Consumible<select value={selectedConsumable} onChange={e => setSelectedConsumable(Number(e.target.value))}>{consumables.map(x => <option key={x.id} value={x.id}>{x.name} - {x.material} - {x.color} - {weight(x.stockGrams ?? x.stockQuantity * 1000)} disp.</option>)}</select></label>
            <label>{tray.enabled ? 'Gramos de una bandeja llena' : 'Gramos por pieza'}<input list="common-grams" type="number" min="0.01" step="0.01" value={grams} onChange={e => setGrams(Number(e.target.value))} /></label><datalist id="common-grams"><option value="50" /><option value="100" /><option value="150" /><option value="200" /><option value="250" /><option value="300" /><option value="500" /><option value="750" /><option value="1000" /></datalist>
            {tray.enabled && !tray.allFull && <label>Gramos de la bandeja parcial<input type="number" min="0.01" step="0.01" value={partialGrams} onChange={e => setPartialGrams(Number(e.target.value))} /></label>}
            <button type="button" onClick={addConsumable}><Plus size={17} />Agregar</button>
          </div>
          {consumableLines.length === 0 ? <Empty>Agrega al menos un filamento o resina.</Empty> : <div className="line-list">{consumableLines.map((line, index) => {
            const item = consumableById.get(line.consumableId)
            return <div className="line-item" key={`${line.consumableId}-${index}`}><span className="color-dot" style={{ background: item?.color.toLowerCase() }} /><div><strong>{item?.name} - {item?.material}</strong><small>{tray.enabled ? `${number(line.grams)} g por bandeja llena${tray.allFull ? '' : ` · ${number(line.partialTrayGrams ?? 0)} g parcial`}` : `${item?.category} - ${item?.color}`}</small>{tray.enabled && !tray.allFull && <label className="tray-line-input">Gramos de la bandeja parcial<input type="number" min="0.01" step="0.01" value={line.partialTrayGrams ?? 0} onChange={e => { const value = Number(e.target.value); setConsumableLines(current => current.map((entry, lineIndex) => lineIndex === index ? { ...entry, partialTrayGrams: value } : entry)); invalidate() }} /></label>}</div><b>{number(totalConsumableGrams(line))} g total</b><button className="icon danger" aria-label="Quitar" onClick={() => { setConsumableLines(current => current.filter((_, i) => i !== index)); invalidate() }}><Trash2 size={16} /></button></div>
          })}</div>}
        </section>}

        {wizardStep === 2 && <section className="panel">
          <div className="section-title"><div><span className="step">03</span><h2>Materiales adicionales</h2></div></div>
          <div className="inline-form material-picker">
            <label>Material<select value={selectedMaterial} onChange={e => setSelectedMaterial(Number(e.target.value))}><option value={0}>Seleccionar</option>{materials.map(x => <option key={x.id} value={x.id}>{x.name} - {money(x.unitPrice, settings?.currencySymbol)}/{x.unit}</option>)}</select></label>
            <label>Cantidad<input type="number" min="0.01" step="0.01" value={materialQuantity} onChange={e => setMaterialQuantity(Number(e.target.value))} /></label>
            <button type="button" className="secondary" onClick={addMaterial}><Plus size={17} />Agregar</button>
          </div>
          {materialLines.length > 0 && <div className="line-list">{materialLines.map((line, index) => { const item = materialById.get(line.materialId); return <div className="line-item" key={`${line.materialId}-${index}`}><div><strong>{item?.name}</strong><small>{item?.category} - {item?.unit}</small></div><b>{number(line.quantity)}  {money(item?.unitPrice ?? 0, settings?.currencySymbol)}</b><button className="icon danger" aria-label="Quitar" onClick={() => { setMaterialLines(current => current.filter((_, i) => i !== index)); invalidate() }}><Trash2 size={16} /></button></div> })}</div>}
          <div className="form-grid two compact-fields">
            <label className="span-2">Notas<textarea rows={3} value={form.notes} onChange={e => update('notes', e.target.value)} placeholder="Acabados, entrega, observaciones" /></label>
          </div>
        </section>}

        {wizardStep === 3 && <section className="panel">
          <div className="section-title"><div><span className="step">04</span><h2>Precio final</h2></div></div>
          <div className="form-grid two compact-fields">
            <label>Ganancia deseada<select value={form.profitMultiplier} onChange={e => update('profitMultiplier', Number(e.target.value))}>{profitChoices.map(option => <option key={option.percentage} value={option.multiplier}>+{option.percentage}% (x{option.multiplier})</option>)}</select></label>
            <label>Transporte opcional<input type="number" min="0" step="0.01" value={form.transportCost} onChange={e => update('transportCost', Number(e.target.value))} /></label>
            <label>Empaque por pieza<input type="number" min="0" step="0.01" value={form.packagingCost} onChange={e => update('packagingCost', Number(e.target.value))} /></label>
          </div>
          <div className="formula-note"><strong>Ganancia seleccionada: +{Math.round(((form.profitMultiplier || 3) - 1) * 100)}%</strong><span>Costo total = material + energía + mantenimiento + materiales adicionales + empaque + transporte. El precio final multiplica todo el costo por el porcentaje elegido.</span></div>
        </section>}

        <div className="wizard-actions">
          <button className="ghost" type="button" disabled={wizardStep === 0} onClick={() => setWizardStep(current => Math.max(0, current - 1))}><ArrowLeft size={16} />Atras</button>
          <span>Paso {wizardStep + 1} de {quoteWizardSteps.length}</span>
          {wizardStep < quoteWizardSteps.length - 1
            ? <button type="button" onClick={() => setWizardStep(current => Math.min(quoteWizardSteps.length - 1, current + 1))}>Siguiente<ArrowRight size={16} /></button>
            : <button className="secondary" type="button" disabled={busy || printers.length === 0 || consumables.length === 0} onClick={calculate}><Calculator size={17} />Calcular precio</button>}
        </div>
      </div>

      <aside className="quote-summary panel">
        <p className="eyebrow">RESULTADO</p><h2>Precio recomendado</h2>
        {!calculation ? <div className="summary-placeholder"><Calculator size={34} /><p>Completa los datos y calcula para ver el precio final.</p></div> : <>
          <div className="price-hero"><small>Total sugerido</small><strong>{money(customPrice > 0 ? customPrice : calculation.recommendedPrice, settings?.currencySymbol)}</strong><span>Ganancia aplicada: +{Math.round(((form.profitMultiplier || 3) - 1) * 100)}% (x{form.profitMultiplier || 3})</span><label>Editar precio final<input type="number" min="0.01" step="0.01" value={customPrice || calculation.recommendedPrice} onChange={e => setManualPrice(Number(e.target.value))} /></label>{customPrice > 0 && <button type="button" className="ghost reset-calculated-price" onClick={resetManualPrice}><RotateCcw size={15} />Eliminar precio manual y volver al cálculo</button>}</div>
          <div className="calculation-table-wrap"><table className="calculation-table"><thead><tr><th>Material</th><th>Gramos</th><th>Costo/g</th><th>Costo</th></tr></thead><tbody>{consumableLines.map((line, index) => { const item = consumableById.get(line.consumableId); const costPerGram = item ? (item.category.toLowerCase() === 'resina' ? item.pricePerUnit / Math.max(item.density, 0.0001) / 1000 : item.pricePerUnit / 1000) : 0; const totalGrams = totalConsumableGrams(line); return <tr key={`${line.consumableId}-calculation-${index}`}><td>{item ? `${item.name} - ${item.color}` : `Material ${index + 1}`}</td><td>{number(totalGrams)} g</td><td>{money(costPerGram, settings?.currencySymbol)}</td><td>{money(costPerGram * totalGrams, settings?.currencySymbol)}</td></tr> })}</tbody></table></div>
          <dl className="breakdown">{tray.enabled && <div><dt>Plan de bandejas</dt><dd>{fullTrayCount} llenas{tray.allFull ? '' : ' + 1 parcial'} · {quotedQuantity} piezas</dd></div>}<div><dt>Tiempo total de impresión</dt><dd>{number(totalPrintHours)} hrs</dd></div><div><dt>Potencia de impresora</dt><dd>{number(selectedPrinter?.powerWatts ?? 0)} W</dd></div><div><dt>Consumo de energía</dt><dd>{number(calculation.energyConsumptionKwh)} kWh</dd></div><div><dt>Costo de energía por kWh</dt><dd>{money(settings?.electricityPerKwh ?? 0, settings?.currencySymbol)}</dd></div><div><dt>Costo material</dt><dd>{money(calculation.materialCost, settings?.currencySymbol)}</dd></div><div><dt>Costo energía</dt><dd>{money(calculation.electricityCost, settings?.currencySymbol)}</dd></div><div><dt>Mantenimiento</dt><dd>{money(calculation.maintenanceCost, settings?.currencySymbol)}</dd></div>{calculation.additionalCost > 0 && <div><dt>Materiales y costos adicionales</dt><dd>{money(calculation.additionalCost, settings?.currencySymbol)}</dd></div>}<div className="subtotal"><dt>Costo total</dt><dd>{money(calculation.subtotal, settings?.currencySymbol)}</dd></div></dl>
          <div className="profit-options" aria-label="Opciones de ganancia">{calculation.profitOptions.map(option => <button type="button" className={form.profitMultiplier === option.multiplier ? 'active' : 'ghost'} key={option.percentage} onClick={() => selectProfitOption(option.multiplier, option.price)}><span>+{option.percentage}%</span><strong>{money(option.price, settings?.currencySymbol)}</strong><small>Ganancia: {money(option.profit, settings?.currencySymbol)}</small></button>)}</div>
        </>}
        {saved && <div className="saved-ticket"><CheckCircle2 size={19} /><div><small>Codigo guardado</small><strong>{saved.orderCode}</strong></div><StatusSale sold={sold} /><button className="icon ghost" title="Descargar comprobante PDF" onClick={() => api.downloadVoucher(saved.id).catch(reason => setError((reason as Error).message))}><Download size={16} /></button></div>}
        <div className="summary-actions">
          <button className="secondary" disabled={busy || printers.length === 0 || consumables.length === 0} onClick={calculate}><Calculator size={17} />Calcular precio</button>
          <button disabled={busy || printers.length === 0 || consumables.length === 0} onClick={save}><Save size={17} />{loadedFrom ? 'Guardar como nueva cotización' : 'Guardar cotización'}</button>
          {saved && !sold && <button className="sale-button" disabled={busy} onClick={confirmSale}><ShoppingBag size={17} />Confirmar venta</button>}
          <button className="ghost" disabled={busy} onClick={clear}><RotateCcw size={16} />Limpiar</button>
        </div>
      </aside>
    </div>
  </>
}

function StatusSale({ sold }: { sold: boolean }) { return <span className={`status ${sold ? 'ok' : 'warning'}`}>{sold ? 'VENDIDA' : 'PENDIENTE'}</span> }
