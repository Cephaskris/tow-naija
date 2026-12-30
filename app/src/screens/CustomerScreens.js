import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Dimensions, FlatList, Image, Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useAuth } from '../auth';
import { useFocused, useInterval, useNav } from '../nav';
import { rpc, publicPhotoUrl, supabase, isDemo } from '../supabase';
import { currentPosition, distanceKm, reverseGeocode, searchPlaces } from '../geo';
import { useLiveRefresh } from '../hooks';
import { C, F, R } from '../theme';
import { naira, km, isOnSiteService, MECHANIC_ISSUES, VULCANIZER_ISSUES, PROBLEM, PROBLEM_ICON, SERVICE, SERVICE_ICON, SERVICE_SUB, STATUS, statusLabel, TRUCK, TRUCK_ICON, VEHICLE, VEHICLE_ICON, firstName, minutesLeft, etaMinutes } from '../format';
import { SERVICE_IMAGE, VEHICLE_IMAGE } from '../media';
import TowMap from '../components/TowMap';
import PhotoPicker from '../components/PhotoPicker';
import {
  ArrowBtn, Avatar, Badge, Btn, Card, Chip, Choices, Dots, Empty, Field, Gap, Icon, Loading, OptionTiles, Pulse,
  RatingText, RoundBtn, Row, Screen, Segmented, Sheet, SlideToConfirm, Stars, T, TabBar, TAB_SPACE, Tile, TileRow, Title, ToggleRow, TopBar, useToast,
} from '../ui';
import { DEFAULT_CENTER } from '../config';
import { CUSTOMER_TABS, OPERATOR_TABS } from '../tabs';

const FALLBACK_FROM = { car: 20000, suv: 25000, van_bus: 25000, truck: 80000, mechanic: 8000, vulcanizer: 4000 };
const TRUCKS_FOR = { car: ['wheel_lift', 'flatbed'], suv: ['flatbed'], van_bus: ['flatbed'], truck: ['heavy_duty'] };
const VEHICLE_NOTE = { car: 'Saloon, hatchback, coupé', suv: 'Jeeps, 4×4s and crossovers', van_bus: 'Hiace, Sienna, minibuses', truck: 'Lorries, tippers, tankers' };
const SEARCH_CATALOG = [
  { key: 'mechanic', service: 'mechanic', vehicle: 'car', image: SERVICE_IMAGE.mechanic, title: 'Mobile Mechanic', sub: 'Engine, battery, diagnostics & on-site breakdown repair', icon: 'mc:wrench-outline', keywords: 'mechanic repair engine battery breakdown car fix diagnostic alternator starter' },
  { key: 'vulcanizer', service: 'vulcanizer', vehicle: 'car', image: SERVICE_IMAGE.vulcanizer, title: 'Vulcanizer / Tyre Repair', sub: 'Flat tyre patching, spare wheel change, air & valve fix', icon: 'mc:tire', keywords: 'vulcanizer tyre tire flat puncture air pump wheel patch tube rim' },
  { key: 'tow-car', service: 'tow', vehicle: 'car', image: VEHICLE_IMAGE.car, title: 'Tow a Car', sub: 'Saloon, hatchback, coupé · Wheel-lift / Flatbed', icon: 'mc:car-side', keywords: 'tow car saloon sedan hatchback coupe wheel lift flatbed' },
  { key: 'tow-suv', service: 'tow', vehicle: 'suv', image: VEHICLE_IMAGE.suv, title: 'Tow an SUV', sub: 'Jeeps, 4×4s and crossovers · Flatbed', icon: 'mc:car-estate', keywords: 'tow suv jeep 4x4 crossover flatbed' },
  { key: 'tow-van', service: 'tow', vehicle: 'van_bus', image: VEHICLE_IMAGE.van_bus, title: 'Tow a Bus / Van', sub: 'Hiace, Sienna, minibuses · Flatbed', icon: 'mc:van-utility', keywords: 'tow bus van hiace sienna minibus flatbed' },
  { key: 'tow-truck', service: 'tow', vehicle: 'truck', image: VEHICLE_IMAGE.truck, title: 'Tow a Truck', sub: 'Lorries, tippers, tankers · Heavy-duty', icon: 'mc:truck-outline', keywords: 'tow truck lorry tipper tanker heavy duty' },
];
const ROADSIDE_CARDS = {
  mechanic: {
    image: require('../../assets/welcome-4.jpg'),
    title: 'Mobile Mechanic',
    sub: 'Engine, battery, starter & on-site breakdown repair',
    badges: [['map-pin', 'Comes to you'], ['mc:wrench-outline', 'Verified mechanics']],
    cta: 'Request Mechanic',
  },
  vulcanizer: {
    image: require('../../assets/welcome-5.jpg'),
    title: 'Vulcanizer / Tyre Repair',
    sub: 'Flat tyre patching, spare change & mobile air pump',
    badges: [['map-pin', 'Comes to you'], ['mc:tire', 'Mobile tyre care']],
    cta: 'Request Vulcanizer',
  },
};

/* =========================================================
   Home — "Welcome! Choose a service" carousel, search, or map
   ========================================================= */
export function CustomerHome() {
  const nav = useNav();
  const focused = useFocused();
  const { profile } = useAuth();
  const toast = useToast();
  const ins = useSafeAreaInsets();
  const [view, setView] = useState('cards');
  const [service, setService] = useState('tow');
  const [searchQ, setSearchQ] = useState('');
  const [me, setMe] = useState(null);
  const [addr, setAddr] = useState('Finding your location…');
  const [active, setActive] = useState(null);
  const [from, setFrom] = useState(FALLBACK_FROM);
  const [slide, setSlide] = useState(0);
  const scrollRef = useRef(null);
  const searchInputRef = useRef(null);
  const win = Dimensions.get('window');
  const cardW = win.width - 36 - 48;
  const cardH = Math.min(Math.max(360, win.height - 500), 480);

  const locate = useCallback(async () => {
    try {
      const p = await currentPosition();
      setMe(p);
      setAddr(await reverseGeocode(p.lat, p.lng));
    } catch (e) {
      setAddr('Set your pickup point');
      toast.show(e.message, 'error');
    }
  }, [toast]);

  const loadActive = useCallback(async () => {
    try {
      const id = await rpc('my_active_request');
      setActive(id ? await rpc('get_request_detail', { p_request: id }) : null);
    } catch (e) { /* offline: keep last */ }
  }, []);

  useEffect(() => {
    locate();
    supabase.from('pricing_rates').select('*').then(({ data }) => {
      if (!data || !data.length) return;
      const min = Object.fromEntries(data.map((r) => [r.truck_type, Number(r.min_fare)]));
      setFrom({
        ...Object.fromEntries(Object.keys(TRUCKS_FOR).map((v) => [v, Math.min(...TRUCKS_FOR[v].map((t) => min[t] || Infinity))])),
        mechanic: min.mechanic || FALLBACK_FROM.mechanic,
        vulcanizer: min.vulcanizer || FALLBACK_FROM.vulcanizer,
      });
    }, () => {});
  }, [locate]);
  useEffect(() => { if (focused) loadActive(); }, [focused, loadActive]);
  useInterval(loadActive, 12000, focused);

  const pickup = me ? { ...me, address: addr } : null;
  const start = (vehicle, svc = service) => nav.push('NewRequest', { pickup, vehicle: vehicle || 'car', service: svc || 'tow' });
  const searchResults = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return [];
    return SEARCH_CATALOG.filter((item) =>
      item.title.toLowerCase().includes(q) ||
      item.sub.toLowerCase().includes(q) ||
      item.keywords.includes(q)
    );
  }, [searchQ]);
  const camera = useMemo(() => (me ? { id: `me-${me.lat.toFixed(4)}-${view}`, lat: me.lat, lng: me.lng, zoom: 15 } : { id: 'default', ...DEFAULT_CENTER, zoom: 12 }), [me, view]);
  const markers = useMemo(() => (me ? [{ id: 'me', kind: 'me', ...me }] : []), [me]);
  const toggle = <Segmented value={view} onChange={setView} options={[{ value: 'cards', icon: 'layers', label: 'Vehicle cards' }, { value: 'map', icon: 'map', label: 'Map' }]} />;

  const activeOnSite = active && isOnSiteService(active.service_type);
  const activeCard = active ? (
    <Card onPress={() => nav.push('RequestLive', { id: active.id })} style={{ gap: 14 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Badge icon={activeOnSite ? SERVICE_ICON[active.service_type] : 'activity'} text={`${activeOnSite ? SERVICE[active.service_type] : 'Your tow'} · ${active.ref}`} />
        <ArrowBtn label="Open your request" onPress={() => nav.push('RequestLive', { id: active.id })} />
      </Row>
      <View style={{ gap: 2 }}>
        <T v="h2">{statusLabel(active.status, active.service_type)}</T>
        <T muted numberOfLines={1}>{activeOnSite ? active.pickup_address : `${active.pickup_address} → ${active.dropoff_address}`}</T>
      </View>
      <TileRow>
        <Tile tone="soft" icon="₦" label={active.final_price ? 'Agreed' : 'Offer'} value={naira(active.final_price || active.offer_amount)} />
        <Tile tone="soft" icon="navigation" label={activeOnSite ? 'Service' : 'Distance'} value={activeOnSite ? 'On-site' : km(active.distance_km)} />
      </TileRow>
    </Card>
  ) : null;

  if (view === 'map') {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <StatusBar style="dark" />
        <TowMap markers={markers} camera={camera} />
        <View style={[styles.floatTop, { top: ins.top + 10 }]}>
          <RoundBtn name="search" label="Search pickup" float onPress={() => start(null)} />
          <View style={styles.float}>{toggle}</View>
          <RoundBtn name="crosshair" label="My location" float onPress={locate} />
        </View>
        <Sheet style={{ bottom: 10 + TAB_SPACE - 10 }}>
          {activeCard || (
            <>
              <Row style={{ alignItems: 'flex-start' }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="h2">Your location</T>
                  <T muted numberOfLines={2}>{addr}</T>
                </View>
                <Badge icon="map-pin" text="Pickup" />
              </Row>
              <TileRow>
                <Tile tone="soft" icon="clock" label="Offers in" value="~3 min" />
                <Tile tone="soft" icon="shield" label="Operators" value="Verified" />
                <Tile tone="soft" icon="₦" label="Pay" value="On delivery" />
              </TileRow>
              <SlideToConfirm label="Slide to request a tow" onConfirm={() => start(null)} endIcon="arrow-up-right" />
            </>
          )}
        </Sheet>
        <TabBar items={CUSTOMER_TABS} active="CustomerHome" onChange={(k) => nav.reset(k, { tab: true })} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Screen bottomSpace={TAB_SPACE + 10}>
        <StatusBar style="dark" />
        <TopBar
          left={<RoundBtn name="search" label="Search services" onPress={() => searchInputRef.current?.focus()} />}
          middle={toggle}
          right={<RoundBtn name="bell" label="Notifications" onPress={() => nav.push('Notifications')} />}
        />
        <Gap h={8} />
        <Title title={`Welcome${profile?.full_name ? `, ${firstName(profile.full_name)}` : ''}!`} sub={active ? 'Your request is in progress' : 'Find a tow truck, mechanic or vulcanizer'} />
        <Gap h={12} />
        {activeCard || (
          <>
            <View style={styles.homeSearchBox}>
              <Icon name="search" size={18} color={C.muted} />
              <TextInput
                ref={searchInputRef}
                value={searchQ}
                onChangeText={setSearchQ}
                placeholder="Search tow truck, mechanic, vulcanizer, tyre…"
                placeholderTextColor={C.faint}
                style={styles.homeSearchInput}
                returnKeyType="search"
              />
              {searchQ ? (
                <Pressable onPress={() => setSearchQ('')} hitSlop={8} accessibilityLabel="Clear search">
                  <Icon name="x" size={17} color={C.muted} />
                </Pressable>
              ) : null}
            </View>

            {searchQ.trim().length > 0 ? (
              <View style={{ gap: 10, marginTop: 12 }}>
                {searchResults.length ? searchResults.map((item) => (
                  <Card
                    key={item.key}
                    onPress={() => { setSearchQ(''); start(item.vehicle, item.service); }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 }}
                  >
                    <Image source={item.image} style={styles.searchItemThumb} resizeMode="cover" />
                    <View style={{ flex: 1 }}>
                      <T v="bodyBold">{item.title}</T>
                      <T v="small" muted numberOfLines={1}>{item.sub}</T>
                      <T v="tiny" color={C.ink} style={{ marginTop: 2 }}>
                        from {naira(item.service === 'tow' ? from[item.vehicle] : from[item.service])}
                      </T>
                    </View>
                    <ArrowBtn size={42} label={item.title} onPress={() => { setSearchQ(''); start(item.vehicle, item.service); }} />
                  </Card>
                )) : (
                  <Card style={{ alignItems: 'center', paddingVertical: 22, gap: 6 }}>
                    <T v="bodyBold">No matching service</T>
                    <T v="small" muted center>Try searching "mechanic", "vulcanizer", "tyre", "car" or "SUV".</T>
                  </Card>
                )}
              </View>
            ) : (
              <>
                <Gap h={12} />
                <View style={styles.serviceTabs}>
                  {Object.keys(SERVICE).map((k) => {
                    const on = service === k;
                    return (
                      <Pressable
                        key={k}
                        onPress={() => setService(k)}
                        style={[styles.serviceTab, on && styles.serviceTabActive]}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: on }}
                      >
                        <Icon name={SERVICE_ICON[k]} size={16} color={on ? C.white : C.ink} />
                        <T v="label" color={on ? C.white : C.ink} numberOfLines={1} style={{ fontFamily: on ? F.semi : F.medium }}>
                          {k === 'tow' ? 'Tow' : k === 'mechanic' ? 'Mechanic' : 'Vulcanizer'}
                        </T>
                      </Pressable>
                    );
                  })}
                </View>
                <Gap h={12} />
                {service === 'tow' ? (
                  <>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
                    >
                      {Object.keys(VEHICLE).map((v, idx) => {
                        const isSelected = slide === idx;
                        return (
                          <Pressable
                            key={v}
                            onPress={() => {
                              if (isSelected) {
                                start(v, 'tow');
                              } else {
                                setSlide(idx);
                                scrollRef.current?.scrollTo({ x: idx * (cardW + 12), animated: true });
                              }
                            }}
                            style={[styles.vQuickPill, isSelected && styles.vQuickPillActive]}
                          >
                            <Icon name={VEHICLE_ICON[v]} size={16} color={C.ink} />
                            <T v="label" style={{ fontFamily: isSelected ? F.semi : F.medium }}>{VEHICLE[v]}</T>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                    <ScrollView
                      ref={scrollRef}
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      snapToInterval={cardW + 12}
                      decelerationRate="fast"
                      onMomentumScrollEnd={(e) => setSlide(Math.round(e.nativeEvent.contentOffset.x / (cardW + 12)))}
                      style={{ marginHorizontal: -18 }}
                      contentContainerStyle={{ paddingHorizontal: 18, gap: 12 }}
                    >
                      {Object.keys(VEHICLE).map((v) => (
                        <Pressable
                          key={v}
                          onPress={() => start(v, 'tow')}
                          style={({ pressed }) => [
                            styles.vCard,
                            { width: cardW, height: cardH },
                            pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Request a tow for a ${VEHICLE[v]}`}
                        >
                          <Image source={VEHICLE_IMAGE[v]} style={styles.vBgImage} resizeMode="cover" />
                          <View style={styles.vScrimTop} pointerEvents="none" />
                          <Row gap={8} style={{ justifyContent: 'space-between', zIndex: 2 }}>
                            <Row gap={8} style={{ flexWrap: 'wrap', flex: 1 }}>
                              <Badge dark icon="tag" text={`from ${naira(from[v])}`} />
                              <Badge dark icon="mc:tow-truck" text={TRUCKS_FOR[v].map((t) => TRUCK[t]).join(' / ')} />
                            </Row>
                          </Row>
                          <View style={styles.vFoot}>
                            <View style={{ flex: 1 }}>
                              <T v="h3" color={C.white}>{VEHICLE[v]}</T>
                              <T v="small" color="#D4D4D4" numberOfLines={1}>{VEHICLE_NOTE[v]}</T>
                            </View>
                            <View style={styles.vActionPill}>
                              <T v="label" color={C.ink} style={{ fontFamily: F.semi }}>Select</T>
                              <View style={styles.vActionArrow}>
                                <Icon name="arrow-up-right" size={16} color={C.ink} />
                              </View>
                            </View>
                          </View>
                        </Pressable>
                      ))}
                    </ScrollView>
                    <Gap h={14} />
                    <Dots count={4} index={slide} />
                  </>
                ) : (
                  <Pressable
                    onPress={() => start('car', service)}
                    style={({ pressed }) => [
                      styles.vCard,
                      { height: cardH },
                      pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={ROADSIDE_CARDS[service].cta}
                  >
                    <Image source={ROADSIDE_CARDS[service].image} style={styles.vBgImage} resizeMode="cover" />
                    <View style={styles.vScrimTop} pointerEvents="none" />
                    <Row gap={8} style={{ flexWrap: 'wrap', zIndex: 2 }}>
                      <Badge dark icon="tag" text={`from ${naira(from[service])}`} />
                      {ROADSIDE_CARDS[service].badges.map(([ic, tx]) => (
                        <Badge key={tx} dark icon={ic} text={tx} />
                      ))}
                    </Row>
                    <View style={styles.vFoot}>
                      <View style={{ flex: 1 }}>
                        <T v="h3" color={C.white}>{ROADSIDE_CARDS[service].title}</T>
                        <T v="small" color="#D4D4D4" numberOfLines={2}>{ROADSIDE_CARDS[service].sub}</T>
                      </View>
                      <View style={styles.vActionPill}>
                        <T v="label" color={C.ink} style={{ fontFamily: F.semi }}>Request</T>
                        <View style={styles.vActionArrow}>
                          <Icon name="arrow-up-right" size={16} color={C.ink} />
                        </View>
                      </View>
                    </View>
                  </Pressable>
                )}
              </>
            )}
          </>
        )}
        <Gap h={18} />
        <Card onPress={() => start(Object.keys(VEHICLE)[slide] || 'car')} style={{ gap: 12 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T v="tiny" muted>Pickup · Tap to set destination</T>
              <T v="bodyBold" numberOfLines={1}>{addr}</T>
            </View>
            <RoundBtn name="crosshair" label="Refresh my location" onPress={locate} style={{ backgroundColor: C.soft }} />
          </Row>
        </Card>
        <Gap h={12} />
        <TileRow>
          <Tile icon="shield" label="Operators" value="Verified" />
          <Tile icon="lock" label="Start code" value="You hold it" />
          <Tile icon="₦" label="You pay" value="On delivery" />
        </TileRow>
      </Screen>
      <TabBar items={CUSTOMER_TABS} active="CustomerHome" onChange={(k) => nav.reset(k, { tab: true })} />
    </View>
  );
}

/* =========================================================
   Pick a location — search or drag the map under a fixed pin
   ========================================================= */
export function PickLocation({ params }) {
  const nav = useNav();
  const ins = useSafeAreaInsets();
  const toast = useToast();
  const start = params.initial || DEFAULT_CENTER;
  const [center, setCenter] = useState(start);
  const [address, setAddress] = useState(params.initial?.address || '');
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [cam, setCam] = useState({ id: 'start', lat: start.lat, lng: start.lng, zoom: 16 });
  const [resolving, setResolving] = useState(false);
  const centerRef = useRef(center);
  centerRef.current = center;

  useEffect(() => {
    if (q.trim().length < 3) { setResults([]); return undefined; }
    const t = setTimeout(() => { searchPlaces(q, centerRef.current).then(setResults, () => setResults([])); }, 350);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const t = setTimeout(async () => {
      setResolving(true);
      setAddress(await reverseGeocode(center.lat, center.lng));
      setResolving(false);
    }, 500);
    return () => clearTimeout(t);
  }, [center]);

  const choose = (r) => {
    setResults([]); setQ('');
    setCam({ id: r.id, lat: r.lat, lng: r.lng, zoom: 16 });
    setCenter({ lat: r.lat, lng: r.lng });
    setAddress([r.title, r.subtitle].filter(Boolean).join(', '));
  };
  const useMine = async () => {
    try { const p = await currentPosition(); setCam({ id: `me${Date.now()}`, ...p, zoom: 17 }); setCenter(p); } catch (e) { toast.show(e.message, 'error'); }
  };
  const confirm = () => { params.onPick && params.onPick({ ...center, address }); nav.pop(); };
  const isPickup = params.kind === 'pickup';

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TowMap camera={cam} onCenter={(c) => setCenter({ lat: c.lat, lng: c.lng })} />
      <View pointerEvents="none" style={styles.centerPin}>
        <View style={[styles.pinHead, !isPickup && { backgroundColor: C.accent }]}>
          <Icon name={isPickup ? 'mc:car-side' : 'flag'} size={isPickup ? 18 : 16} />
        </View>
        <View style={styles.pinStem} />
      </View>
      <View style={[styles.searchWrap, { paddingTop: ins.top + 10 }]}>
        <Row gap={10}>
          <RoundBtn name="arrow-left" label="Back" float onPress={nav.pop} />
          <View style={[styles.searchBox, styles.float]}>
            <Icon name="search" size={18} color={C.muted} />
            <TextInput value={q} onChangeText={setQ} placeholder={isPickup ? 'Search pickup place' : 'Mechanic, street or area'} placeholderTextColor={C.faint} style={styles.searchInput} autoFocus={!isPickup} />
          </View>
        </Row>
        {results.length ? (
          <View style={[styles.results, styles.float]}>
            {results.map((r) => (
              <Pressable key={r.id} onPress={() => choose(r)} style={styles.resultRow}>
                <View style={styles.resultIcon}><Icon name="map-pin" size={16} /></View>
                <View style={{ flex: 1 }}>
                  <T v="bodyBold" numberOfLines={1}>{r.title}</T>
                  {r.subtitle ? <T v="small" muted numberOfLines={1}>{r.subtitle}</T> : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      <Sheet>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="small" muted>{isPickup ? 'Pickup · where the vehicle is' : 'Drop-off · where it should go'}</T>
            <T v="h3" numberOfLines={2}>{resolving ? 'Finding address…' : address || 'Move the map to place the pin'}</T>
          </View>
          {isPickup ? <RoundBtn name="crosshair" label="Use my location" onPress={useMine} style={{ backgroundColor: C.soft }} /> : null}
        </Row>
        <Btn title={isPickup ? 'Confirm pickup' : 'Confirm drop-off'} onPress={confirm} disabled={resolving} />
      </Sheet>
    </View>
  );
}

/* =========================================================
   New request — 3 steps: route → vehicle → offer
   ========================================================= */
const VEHICLE_OPTIONS = Object.keys(VEHICLE).map((k) => ({ value: k, label: VEHICLE[k], icon: VEHICLE_ICON[k], image: VEHICLE_IMAGE[k] }));
const PROBLEM_OPTIONS = Object.keys(PROBLEM).map((k) => ({ value: k, label: PROBLEM[k], icon: PROBLEM_ICON[k] }));

export function NewRequest({ params }) {
  const nav = useNav();
  const toast = useToast();
  const { uid } = useAuth();
  const [step, setStep] = useState(1);
  const [serviceType, setServiceType] = useState(params.service || 'tow');
  const isOnSite = isOnSiteService(serviceType);
  const [pickup, setPickup] = useState(params.pickup || null);
  const [dropoff, setDropoff] = useState(null);
  const [issueChoice, setIssueChoice] = useState(params.service === 'vulcanizer' ? 'puncture' : params.service === 'mechanic' ? 'wont_start' : 'breakdown');
  const [v, setV] = useState({
    vehicle_type: params.vehicle || 'car',
    vehicle_desc: '',
    problem_type: params.service === 'vulcanizer' ? 'flat_tyre' : params.service === 'mechanic' ? 'wont_start' : 'breakdown',
    wheels_roll: true,
    keys_available: true,
    notes: '',
  });
  const [photos, setPhotos] = useState([]);
  const [est, setEst] = useState(null);
  const [offer, setOffer] = useState(0);
  const [payment, setPayment] = useState('cash');
  const [busy, setBusy] = useState(false);

  const set = (k, val) => setV((cur) => ({ ...cur, [k]: val }));
  const pick = (kind) => nav.push('PickLocation', { kind, initial: kind === 'pickup' ? pickup : dropoff || pickup, onPick: kind === 'pickup' ? setPickup : setDropoff });

  const switchService = (nextSvc) => {
    setServiceType(nextSvc);
    if (nextSvc === 'vulcanizer') {
      setIssueChoice('puncture');
      set('problem_type', 'flat_tyre');
    } else if (nextSvc === 'mechanic') {
      setIssueChoice('wont_start');
      set('problem_type', 'wont_start');
    } else {
      setIssueChoice('breakdown');
      set('problem_type', 'breakdown');
    }
  };

  const activeIssueOptions = serviceType === 'mechanic' ? MECHANIC_ISSUES : serviceType === 'vulcanizer' ? VULCANIZER_ISSUES : PROBLEM_OPTIONS;
  const selectIssue = (val) => {
    setIssueChoice(val);
    const opt = activeIssueOptions.find((o) => o.value === val);
    set('problem_type', opt?.problem || val);
  };

  const estimate = useCallback(async () => {
    const dest = isOnSite ? pickup : dropoff;
    const e = await rpc('estimate_fare', {
      p_pickup_lat: pickup.lat,
      p_pickup_lng: pickup.lng,
      p_dropoff_lat: dest.lat,
      p_dropoff_lng: dest.lng,
      p_vehicle_type: v.vehicle_type,
      p_wheels_roll: v.wheels_roll,
      p_service_type: serviceType,
    });
    setEst(e);
    return e;
  }, [pickup, dropoff, isOnSite, serviceType, v.vehicle_type, v.wheels_roll]);

  const next = async () => {
    try {
      if (step === 1) {
        if (!pickup) { toast.show('Set your vehicle location.', 'error'); return; }
        if (!isOnSite && !dropoff) { toast.show('Set both pickup and drop-off.', 'error'); return; }
        setBusy(true);
        const e = await estimate();
        setBusy(false);
        if (!e.in_service) { toast.show('Townaija is not available in this area yet. We are live in Abuja.', 'error'); return; }
        setStep(2);
      } else if (step === 2) {
        if (photos.some((p) => p.uploading)) { toast.show('Wait for photos to finish uploading.', 'error'); return; }
        setBusy(true);
        const e = await estimate();
        setOffer(e.recommended_fare);
        setBusy(false);
        setStep(3);
      }
    } catch (e) {
      setBusy(false);
      toast.show(e.message, 'error');
    }
  };
  const submit = async () => {
    if (offer < est.fare_floor) { toast.show(`Lowest offer for this service is ${naira(est.fare_floor)}.`, 'error'); return; }
    setBusy(true);
    const dest = isOnSite ? pickup : dropoff;
    const selectedOpt = activeIssueOptions.find((o) => o.value === issueChoice);
    const issuePrefix = isOnSite && selectedOpt ? `[${selectedOpt.label}] ` : '';
    const fullNotes = `${issuePrefix}${(v.notes || '').trim()}`.trim();
    try {
      const id = await rpc('create_tow_request', {
        p: {
          service_type: serviceType,
          pickup_lat: pickup.lat, pickup_lng: pickup.lng, pickup_address: pickup.address || '',
          dropoff_lat: dest.lat, dropoff_lng: dest.lng, dropoff_address: isOnSite ? (pickup.address || 'On-site service') : (dest.address || ''),
          ...v,
          notes: fullNotes,
          photo_paths: photos.filter((p) => p.path).map((p) => p.path), offer_amount: offer, payment_method: payment,
        },
      });
      nav.resetTo([['CustomerHome'], ['RequestLive', { id }]]);
    } catch (e) {
      setBusy(false);
      toast.show(e.message, 'error');
    }
  };
  const back = () => (step > 1 ? setStep(step - 1) : nav.pop());
  const titles = {
    1: isOnSite
      ? ['Where are you?', `A mobile ${serviceType === 'vulcanizer' ? 'vulcanizer' : 'mechanic'} will come to you`]
      : ['Where to?', 'Set the pickup and drop-off'],
    2: ['Your vehicle', isOnSite ? 'Help the technician bring the right tools' : 'Help operators send the right truck'],
    3: ['Name your price', `${isOnSite ? 'Nearby technicians' : 'Operators'} accept it or counter`],
  };

  const footer = step < 3
    ? <Btn title="Continue" onPress={next} loading={busy} icon="arrow-right" />
    : <SlideToConfirm label={`Slide to request · ${naira(offer)}`} onConfirm={submit} loading={busy} disabled={!est || offer < est.fare_floor} endIcon="arrow-up-right" />;

  return (
    <Screen footer={footer}>
      <TopBar onBack={back} middle={<Badge text={`Step ${step} of 3`} />} title={titles[step][0]} sub={titles[step][1]} />
      <View style={styles.progress}>{[1, 2, 3].map((n) => <View key={n} style={[styles.progressBar, n <= step && { backgroundColor: C.ink }]} />)}</View>

      {step === 1 ? (
        <View style={{ gap: 12 }}>
          <View style={styles.serviceTabs}>
            {Object.keys(SERVICE).map((k) => {
              const on = serviceType === k;
              return (
                <Pressable key={k} onPress={() => switchService(k)} style={[styles.serviceTab, on && styles.serviceTabActive]}>
                  <Icon name={SERVICE_ICON[k]} size={15} color={on ? C.white : C.ink} />
                  <T v="label" color={on ? C.white : C.ink} numberOfLines={1} style={{ fontFamily: on ? F.semi : F.medium }}>
                    {k === 'tow' ? 'Tow' : k === 'mechanic' ? 'Mechanic' : 'Vulcanizer'}
                  </T>
                </Pressable>
              );
            })}
          </View>
          <Card style={{ gap: 0, paddingVertical: 8 }}>
            <Pressable style={styles.routeRow} onPress={() => pick('pickup')} accessibilityRole="button">
              <View style={styles.routeDot} />
              <View style={{ flex: 1 }}>
                <T v="small" muted>{isOnSite ? 'Your vehicle location' : 'Pickup · vehicle location'}</T>
                <T v="bodyBold" numberOfLines={1}>{pickup?.address || 'Set your location'}</T>
              </View>
              <Icon name="chevron-right" color={C.faint} />
            </Pressable>
            {!isOnSite ? (
              <>
                <View style={styles.routeLine} />
                <Pressable style={styles.routeRow} onPress={() => pick('dropoff')} accessibilityRole="button">
                  <View style={styles.routeFlag}><Icon name="flag" size={12} /></View>
                  <View style={{ flex: 1 }}>
                    <T v="small" muted>Drop-off</T>
                    <T v="bodyBold" numberOfLines={1}>{dropoff?.address || 'Where should it go?'}</T>
                  </View>
                  <Icon name="chevron-right" color={C.faint} />
                </Pressable>
              </>
            ) : null}
          </Card>
          <Card tone="soft" style={{ flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: C.white }}>
            <View style={styles.tipIcon}><Icon name="info" size={16} /></View>
            <T v="small" muted style={{ flex: 1 }}>
              {isOnSite
                ? (serviceType === 'vulcanizer'
                  ? 'No towing needed — a mobile vulcanizer will meet you here with tyre tools and air.'
                  : 'No towing needed — a verified mobile mechanic will come diagnose and fix your car on-site.')
                : "Choose your mechanic's workshop, your home or a safe car park."}
            </T>
          </Card>
        </View>
      ) : null}

      {step === 2 ? (
        <View style={{ gap: 20 }}>
          <View style={{ gap: 10 }}><T v="label">Vehicle type</T><OptionTiles options={VEHICLE_OPTIONS} value={v.vehicle_type} onChange={(x) => set('vehicle_type', x)} /></View>
          <Field label="Make and model" icon="edit-2" value={v.vehicle_desc} onChangeText={(x) => set('vehicle_desc', x)} placeholder="e.g. Toyota Corolla 2012, black" />
          <View style={{ gap: 10 }}>
            <T v="label">{serviceType === 'vulcanizer' ? 'What tyre help do you need?' : serviceType === 'mechanic' ? 'What seems to be the fault?' : 'What happened?'}</T>
            <Choices options={activeIssueOptions} value={issueChoice} onChange={selectIssue} />
          </View>
          {!isOnSite ? (
            <Card style={{ gap: 0, paddingVertical: 8 }}>
              <ToggleRow icon="mc:tire" label="Can the wheels roll?" hint="If not, only flatbed trucks are sent." value={v.wheels_roll} onValueChange={(x) => set('wheels_roll', x)} />
              <ToggleRow icon="key" label="Keys available?" value={v.keys_available} onValueChange={(x) => set('keys_available', x)} />
            </Card>
          ) : null}
          <View style={{ gap: 10 }}>
            <T v="label">Photos of the {serviceType === 'vulcanizer' ? 'tyre / wheel' : 'vehicle'}</T>
            <PhotoPicker items={photos} setItems={setPhotos} uid={uid} max={3} onError={(m) => toast.show(m, 'error')} />
            <T v="small" muted>{isOnSite ? 'Technicians quote faster when they can see the issue.' : 'Operators quote faster with photos.'}</T>
          </View>
          <Field label={`Note for the ${serviceType === 'vulcanizer' ? 'vulcanizer' : serviceType === 'mechanic' ? 'mechanic' : 'operator'} (optional)`} icon="message-circle" value={v.notes} onChangeText={(x) => set('notes', x)} placeholder={serviceType === 'vulcanizer' ? 'e.g. Rear left tyre punctured, spare is in the boot' : serviceType === 'mechanic' ? 'e.g. Car cranks but will not start, parked by Total station' : 'e.g. Parked by the Total filling station'} multiline inputStyle={{ minHeight: 72, textAlignVertical: 'top' }} />
        </View>
      ) : null}

      {step === 3 && est ? (
        <View style={{ gap: 14 }}>
          <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 22 }}>
            <T v="small" muted>Your offer</T>
            <Row gap={14}>
              <RoundBtn name="minus" label="Lower offer by 1,000" style={{ backgroundColor: C.soft }} onPress={() => setOffer((o) => Math.max(est.fare_floor, o - 1000))} />
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <T v="display" style={{ fontSize: 36 }}>₦</T>
                <TextInput
                  value={offer ? Math.round(offer).toLocaleString('en-NG') : ''}
                  onChangeText={(t) => setOffer(Number(t.replace(/\D/g, '')) || 0)}
                  keyboardType="number-pad"
                  style={styles.offerInput}
                  accessibilityLabel="Your offer in naira"
                />
              </View>
              <RoundBtn name="plus" label="Raise offer by 1,000" active onPress={() => setOffer((o) => o + 1000)} />
            </Row>
            <T v="small" color={offer < est.fare_floor ? C.red : C.muted} center>
              {offer < est.fare_floor ? `Too low. Minimum is ${naira(est.fare_floor)}` : offer < est.range_low ? 'Below the usual price. Providers may counter.' : 'A fair offer gets accepted faster.'}
            </T>
          </Card>
          <TileRow scroll>
            <Tile icon="navigation" label={isOnSite ? 'Service' : 'Distance'} value={isOnSite ? 'On-site' : km(est.distance_km)} />
            <Tile icon={SERVICE_ICON[serviceType]} label={isOnSite ? 'Provider' : 'Truck'} value={(est.truck_types || []).map((t) => TRUCK[t]).slice(0, 2).join(' / ')} />
            <Tile icon="trending-up" label="Usual price" value={`${naira(est.range_low)}+`} />
            <Tile icon={VEHICLE_ICON[v.vehicle_type]} label="Vehicle" value={VEHICLE[v.vehicle_type]} />
          </TileRow>
          <View style={{ gap: 10 }}>
            <T v="label">Pay by</T>
            <Choices options={[{ value: 'cash', label: 'Cash', icon: 'dollar-sign' }, { value: 'transfer', label: 'Bank transfer', icon: 'repeat' }]} value={payment} onChange={setPayment} />
          </View>
          <T v="small" muted>{isOnSite ? 'You only pay after the repair is completed.' : 'You only pay after your vehicle is delivered.'}</T>
        </View>
      ) : null}
    </Screen>
  );
}

/* =========================================================
   Live request — offers, tracking, start code, delivery, rating
   ========================================================= */
export function RequestLive({ params }) {
  const { id } = params;
  const nav = useNav();
  const focused = useFocused();
  const toast = useToast();
  const ins = useSafeAreaInsets();
  const [job, setJob] = useState(null);
  const [bids, setBids] = useState([]);
  const [busy, setBusy] = useState(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await rpc('get_request_detail', { p_request: id });
      setJob(d);
      setBids(d.status === 'open' ? await rpc('get_request_bids', { p_request: id }) : []);
      setError(null);
    } catch (e) { setError(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(`req-${id}`, [
    { table: 'tow_requests', filter: `id=eq.${id}` },
    { table: 'bids', filter: `request_id=eq.${id}` },
    { table: 'job_tracking', filter: `request_id=eq.${id}` },
  ], load, isDemo() ? 3000 : 8000, focused);

  const act = async (key, fn, okMsg) => {
    setBusy(key);
    try { await fn(); if (okMsg) toast.show(okMsg); await load(); } catch (e) { toast.show(e.message, 'error'); }
    setBusy(null);
  };

  const isOnSite = isOnSiteService(job?.service_type);
  const isVulc = job?.service_type === 'vulcanizer';
  const roleWord = isVulc ? 'vulcanizer' : job?.service_type === 'mechanic' ? 'mechanic' : 'operator';

  const markers = useMemo(() => {
    if (!job) return [];
    const m = [{ id: 'p', kind: 'pickup', lat: job.pickup_lat, lng: job.pickup_lng }];
    if (!isOnSite) m.push({ id: 'd', kind: 'dropoff', lat: job.dropoff_lat, lng: job.dropoff_lng });
    if (job.tracking) m.push({ id: 't', kind: 'truck', lat: job.tracking.lat, lng: job.tracking.lng });
    return m;
  }, [job, isOnSite]);
  const route = useMemo(() => (job && !isOnSite ? [[job.pickup_lat, job.pickup_lng], [job.dropoff_lat, job.dropoff_lng]] : null), [job, isOnSite]);
  const camera = useMemo(() => {
    if (!job) return null;
    if (isOnSite) {
      const pts = [[job.pickup_lat, job.pickup_lng]];
      if (job.tracking && ['matched', 'arrived', 'in_progress'].includes(job.status)) pts.push([job.tracking.lat, job.tracking.lng]);
      return pts.length > 1
        ? { id: `${job.status}-${!!job.tracking}`, fit: pts, bottom: 470 }
        : { id: `${job.status}-single`, lat: job.pickup_lat, lng: job.pickup_lng, zoom: 15, bottom: 470 };
    }
    const pts = [[job.pickup_lat, job.pickup_lng], [job.dropoff_lat, job.dropoff_lng]];
    if (job.tracking && ['matched', 'arrived'].includes(job.status)) pts.push([job.tracking.lat, job.tracking.lng]);
    return { id: `${job.status}-${!!job.tracking}`, fit: pts, bottom: 470 };
  }, [job, isOnSite]);

  if (!job) return error ? <Screen><TopBar onBack={nav.pop} title="Couldn't load" sub={error} /></Screen> : <Loading text="Loading your request…" />;

  const op = job.operator;
  const cancel = () => Alert.alert('Cancel this request?', job.status === 'open' ? `Nearby ${roleWord}s will stop seeing it.` : `Your ${roleWord} is on the way. Please only cancel if you must.`, [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Taking too long', onPress: () => act('cancel', () => rpc('cancel_request', { p_request: id, p_reason: 'Taking too long' }), 'Request cancelled') },
    { text: 'No longer needed', style: 'destructive', onPress: () => act('cancel', () => rpc('cancel_request', { p_request: id, p_reason: 'No longer needed' }), 'Request cancelled') },
  ]);
  const accept = (b) => Alert.alert(`Accept ${naira(b.amount)}?`, `${b.operator_name} will head to your location now.`, [
    { text: 'Not yet', style: 'cancel' },
    { text: 'Accept', onPress: () => act(b.id, () => rpc('accept_bid', { p_bid: b.id }), `${firstName(b.operator_name)} is on the way`) },
  ]);
  const raise = (by) => act('raise', () => rpc('raise_offer', { p_request: id, p_amount: Number(job.offer_amount) + by }), `Offer raised. Nearby ${roleWord}s notified.`);
  const call = (phone) => Linking.openURL(`tel:${phone}`).catch(() => toast.show(phone));
  const left = minutesLeft(job.expires_at);
  const opKm = job.tracking ? distanceKm({ lat: job.tracking.lat, lng: job.tracking.lng }, { lat: job.pickup_lat, lng: job.pickup_lng }) * 1.3 : null;

  let content;
  if (job.status === 'open') {
    content = (
      <>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h2">{bids.length ? `${bids.length} offer${bids.length > 1 ? 's' : ''}` : statusLabel('open', job.service_type)}</T>
            <T muted>Your offer {naira(job.offer_amount)}{left != null ? ` · ${left} min left` : ''}</T>
          </View>
          <Pulse />
        </Row>
        {bids.map((b) => (
          <View key={b.id} style={styles.offer}>
            <Row>
              <Avatar name={b.operator_name} size={44} />
              <View style={{ flex: 1 }}>
                <T v="h3" numberOfLines={1}>{b.operator_name}</T>
                <RatingText avg={b.rating_avg} count={b.rating_count} />
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <T v="price" style={{ fontSize: 22 }}>{naira(b.amount)}</T>
                {b.is_counter ? <Chip label="Counter-offer" tone="amber" /> : <Chip label="Your price" tone="accent" />}
              </View>
            </Row>
            <Row gap={10}>
              <View style={styles.miniStat}><Icon name="clock" size={14} /><T v="label">~{b.eta_minutes} min</T></View>
              <View style={styles.miniStat}><Icon name={TRUCK_ICON[b.truck_type]} size={14} /><T v="label">{TRUCK[b.truck_type]}</T></View>
              <View style={{ flex: 1 }} />
              <ArrowBtn label={`Accept ${b.operator_name}`} onPress={() => accept(b)} loading={busy === b.id} />
            </Row>
          </View>
        ))}
        {!bids.length ? <T v="small" muted>Nearby {roleWord}s have been notified. Offers usually arrive within a few minutes.</T> : null}
        <Row gap={8}>
          <Btn small variant="soft" title={isOnSite ? '+ ₦1,000' : '+ ₦2,000'} onPress={() => raise(isOnSite ? 1000 : 2000)} loading={busy === 'raise'} style={{ flex: 1 }} />
          <Btn small variant="soft" title={isOnSite ? '+ ₦2,000' : '+ ₦5,000'} onPress={() => raise(isOnSite ? 2000 : 5000)} style={{ flex: 1 }} />
          <RoundBtn name="x" label="Cancel request" onPress={cancel} style={{ backgroundColor: C.soft }} />
        </Row>
      </>
    );
  } else if (['matched', 'arrived', 'in_progress', 'delivered'].includes(job.status)) {
    const headline = {
      matched: `${firstName(op?.name)} is on the way`,
      arrived: `${firstName(op?.name)} has arrived`,
      in_progress: isVulc ? 'Fixing your tyre on-site' : job.service_type === 'mechanic' ? 'Inspecting & fixing your car' : 'Towing your vehicle',
      delivered: isVulc ? 'Tyre fixed' : job.service_type === 'mechanic' ? 'Repair finished' : 'Vehicle delivered',
    }[job.status];
    const sub = {
      matched: opKm != null ? `About ${etaMinutes(opKm)} min · ${km(opKm)} away` : (isOnSite ? `Watch your ${roleWord} approach on the map` : 'Watch for the yellow truck on the map'),
      arrived: isOnSite ? `Meet ${firstName(op?.name)} at your vehicle, then share your start code to begin` : 'Check the vehicle together, then share your start code',
      in_progress: isOnSite ? `Working at ${job.pickup_address}` : `Heading to ${job.dropoff_address}`,
      delivered: `Pay ${naira(job.final_price)} by ${job.payment_method === 'transfer' ? 'transfer' : 'cash'}, then confirm`,
    }[job.status];
    content = (
      <>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h2">{headline}</T>
            <T muted numberOfLines={2}>{sub}</T>
          </View>
          {op?.phone ? <RoundBtn name="phone" label={`Call ${roleWord}`} active onPress={() => call(op.phone)} /> : null}
        </Row>
        {op ? (
          <Row>
            <Avatar name={op.name} size={44} />
            <View style={{ flex: 1 }}>
              <T v="h3">{op.name}</T>
              <RatingText avg={op.rating_avg} count={op.rating_count} />
            </View>
            <Badge icon="hash" text={op.truck_plate} />
          </Row>
        ) : null}
        <TileRow>
          <Tile tone="soft" icon="₦" label="Price" value={naira(job.final_price)} />
          <Tile tone="soft" icon={TRUCK_ICON[op?.truck_type] || 'mc:tow-truck'} label={isOnSite ? 'Service' : 'Truck'} value={TRUCK[op?.truck_type] || '—'} />
          <Tile tone="soft" icon="navigation" label={isOnSite ? 'Location' : 'Tow'} value={isOnSite ? 'On-site' : km(job.distance_km)} />
        </TileRow>
        {['matched', 'arrived'].includes(job.status) ? (
          <View style={[styles.codeCard, job.status === 'arrived' && { backgroundColor: C.accent }]}>
            <View style={{ flex: 1 }}>
              <T v="small" muted={job.status !== 'arrived'}>Your start code</T>
              <T v="tiny" muted={job.status !== 'arrived'}>{isOnSite ? 'Share only when the technician arrives to begin' : 'Share only after checking the plate'}</T>
            </View>
            <T style={styles.code}>{job.start_code}</T>
          </View>
        ) : null}
        {job.status === 'delivered' && job.delivery_photo_paths?.length ? (
          <Row gap={8}>{job.delivery_photo_paths.map((p) => <Image key={p} source={{ uri: publicPhotoUrl(p) }} style={styles.thumb} />)}</Row>
        ) : null}
        {job.status === 'delivered'
          ? <SlideToConfirm label={isVulc ? 'Slide to confirm tyre fix' : job.service_type === 'mechanic' ? 'Slide to confirm repair' : 'Slide to confirm delivery'} onConfirm={() => act('confirm', () => rpc('confirm_delivery', { p_request: id }), isOnSite ? 'Thanks! Service completed' : 'Thanks! Tow completed')} loading={busy === 'confirm'} icon="check" endIcon="flag" />
          : null}
        <Row gap={8}>
          {['matched', 'arrived'].includes(job.status) ? <Btn small variant="soft" title="Cancel" onPress={cancel} loading={busy === 'cancel'} style={{ flex: 1 }} /> : null}
          <Btn small variant="soft" title={job.open_dispute ? 'Problem reported' : 'Report a problem'} icon="flag" disabled={job.open_dispute} onPress={() => nav.push('Report', { id, role: 'customer' })} style={{ flex: 1 }} />
        </Row>
      </>
    );
  } else if (job.status === 'completed') {
    content = (
      <>
        <Row>
          <View style={styles.doneIcon}><Icon name="check" size={22} /></View>
          <View style={{ flex: 1 }}><T v="h2">{isVulc ? 'Tyre service completed' : job.service_type === 'mechanic' ? 'Repair completed' : 'Tow completed'}</T><T muted>{job.ref}</T></View>
        </Row>
        <TileRow>
          <Tile tone="soft" icon="user" label={isVulc ? 'Vulcanizer' : job.service_type === 'mechanic' ? 'Mechanic' : 'Operator'} value={firstName(op?.name)} />
          <Tile tone="soft" icon="navigation" label={isOnSite ? 'Service' : 'Distance'} value={isOnSite ? 'On-site' : km(job.distance_km)} />
          <Tile tone="soft" icon="₦" label="Paid" value={naira(job.final_price)} />
        </TileRow>
        {job.my_rating ? (
          <T muted center>You rated this service {job.my_rating} ★. Thank you!</T>
        ) : (
          <View style={{ gap: 12 }}>
            <T v="h3" center>How was {firstName(op?.name)}?</T>
            <Stars value={stars} onChange={setStars} size={26} />
            <Field soft value={comment} onChangeText={setComment} placeholder="Anything to add? (optional)" />
            <Btn title="Submit rating" disabled={!stars} loading={busy === 'rate'} onPress={() => act('rate', () => rpc('rate_job', { p_request: id, p_stars: stars, p_comment: comment }), 'Thanks for rating')} />
          </View>
        )}
        <Btn title="Done" variant="dark" onPress={() => nav.reset('CustomerHome')} />
        {!job.open_dispute ? <Btn small variant="ghost" title="Report a problem" onPress={() => nav.push('Report', { id, role: 'customer' })} /> : null}
      </>
    );
  } else {
    content = (
      <>
        <T v="h2">{job.status === 'expired' ? `No ${roleWord} was chosen in time` : 'Request cancelled'}</T>
        <T muted>{job.status === 'expired' ? 'Try again. A slightly higher offer usually gets faster responses.' : job.cancel_reason || ''}</T>
        <Btn title="Request again" onPress={() => nav.resetTo([['CustomerHome'], ['NewRequest', { service: job.service_type || 'tow', vehicle: job.vehicle_type, pickup: { lat: job.pickup_lat, lng: job.pickup_lng, address: job.pickup_address } }]])} />
        <Btn title="Back to home" variant="soft" onPress={() => nav.reset('CustomerHome')} />
      </>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TowMap markers={markers} route={route} camera={camera} />
      <View style={[styles.floatTop, { top: ins.top + 10 }]}>
        <RoundBtn name="arrow-left" label="Back" float onPress={() => (nav.canGoBack() ? nav.pop() : nav.reset('CustomerHome'))} />
        <View style={[styles.refPill, styles.float]}><T v="label" numberOfLines={1}>{job.ref} · {statusLabel(job.status, job.service_type)}</T></View>
        <RoundBtn name="refresh-cw" label="Refresh" float onPress={load} />
      </View>
      <Sheet style={{ maxHeight: '70%' }}>
        <ScrollView contentContainerStyle={{ gap: 14 }} showsVerticalScrollIndicator={false}>{content}</ScrollView>
      </Sheet>
    </View>
  );
}

/* =========================================================
   Report a problem (both roles)
   ========================================================= */
export function Report({ params }) {
  const nav = useNav();
  const toast = useToast();
  const reasons = params.role === 'operator'
    ? ['Customer did not pay', 'Customer not at pickup', 'Vehicle details were wrong', 'Unsafe situation', 'Other']
    : ['Vehicle was damaged', 'Operator did not show up', 'Asked for more money', 'Rude or unsafe behaviour', 'Other'];
  const [reason, setReason] = useState(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await rpc('raise_dispute', { p_request: params.id, p_reason: reason, p_details: details });
      toast.show('Report sent. Our team will contact you.');
      nav.pop();
    } catch (e) { toast.show(e.message, 'error'); setBusy(false); }
  };
  return (
    <Screen footer={<Btn title="Send report" onPress={submit} disabled={!reason} loading={busy} />}>
      <TopBar onBack={nav.pop} title="Report a problem" sub="We review every report with the job's photos" />
      <Gap h={6} />
      <Choices options={reasons.map((r) => ({ value: r, label: r }))} value={reason} onChange={setReason} />
      <Gap />
      <Field label="What happened?" value={details} onChangeText={setDetails} multiline placeholder="Tell us the details" inputStyle={{ minHeight: 120, textAlignVertical: 'top' }} />
    </Screen>
  );
}

/* =========================================================
   History (both roles)
   ========================================================= */
export function History({ params }) {
  const nav = useNav();
  const { uid, mode } = useAuth();
  const [list, setList] = useState(null);
  const isOp = mode === 'operator';
  const tabs = isOp ? OPERATOR_TABS : CUSTOMER_TABS;
  useEffect(() => {
    const col = isOp ? 'operator_id' : 'customer_id';
    supabase.from('tow_requests').select('id, ref, status, service_type, pickup_address, dropoff_address, final_price, offer_amount, created_at, vehicle_type')
      .eq(col, uid).order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => setList(data || []), () => setList([]));
  }, [uid, isOp]);
  if (!list) return <Loading />;
  const tab = !!params.tab;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Screen scroll={false} padded={false}>
        <View style={{ paddingHorizontal: 18 }}>
          <TopBar onBack={tab ? null : nav.pop} title={isOp ? 'My jobs' : 'My requests'} sub={`${list.length} ${list.length === 1 ? 'request' : 'requests'}`} />
        </View>
        <FlatList
          data={list}
          keyExtractor={(x) => x.id}
          contentContainerStyle={{ paddingHorizontal: 18, gap: 10, paddingBottom: tab ? TAB_SPACE + 10 : 24, paddingTop: 6 }}
          ListEmptyComponent={<Empty icon="clock" title="Nothing here yet" text={isOp ? 'Jobs you take appear here.' : 'Your tow, mechanic and vulcanizer requests appear here.'} />}
          renderItem={({ item: j }) => {
            const onSite = isOnSiteService(j.service_type);
            return (
              <Card onPress={() => nav.push(isOp ? 'OperatorActive' : 'RequestLive', { id: j.id })} style={{ gap: 12 }}>
                <Row>
                  <Image source={onSite ? SERVICE_IMAGE[j.service_type] : VEHICLE_IMAGE[j.vehicle_type]} style={styles.histThumb} resizeMode="cover" />
                  <View style={{ flex: 1 }}>
                    <T v="h3">{onSite ? SERVICE[j.service_type] : VEHICLE[j.vehicle_type]} · {j.ref}</T>
                    <T v="small" muted>{new Date(j.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</T>
                  </View>
                  <T v="value">{naira(j.final_price || j.offer_amount)}</T>
                </Row>
                <T v="small" muted numberOfLines={1}>{onSite ? `On-site · ${j.pickup_address}` : `${j.pickup_address} → ${j.dropoff_address}`}</T>
                <Chip label={statusLabel(j.status, j.service_type)} tone={j.status === 'completed' ? 'green' : ['cancelled', 'expired'].includes(j.status) ? 'fill' : 'accent'} />
              </Card>
            );
          }}
        />
      </Screen>
      {tab ? <TabBar items={tabs} active="History" onChange={(k) => nav.reset(k, { tab: true })} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  floatTop: { position: 'absolute', left: 18, right: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  float: { elevation: 5, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, borderRadius: R.pill },
  vQuickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.white,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: R.pill,
    borderWidth: 1.5,
    borderColor: C.line,
  },
  homeSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.white,
    borderRadius: R.pill,
    paddingHorizontal: 16,
    height: 48,
    borderWidth: 1.5,
    borderColor: C.line,
  },
  homeSearchInput: {
    flex: 1,
    fontFamily: F.medium,
    fontSize: 14,
    color: C.ink,
    paddingVertical: 0,
  },
  searchItemIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchItemThumb: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: C.soft,
  },
  serviceTabs: {
    flexDirection: 'row',
    backgroundColor: C.white,
    borderRadius: R.pill,
    padding: 4,
    gap: 4,
  },
  serviceTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: R.pill,
    paddingHorizontal: 8,
  },
  serviceTabActive: {
    backgroundColor: C.ink,
  },
  roadsideCard: {
    backgroundColor: '#16171A',
    borderRadius: 32,
    padding: 16,
    justifyContent: 'space-between',
    gap: 16,
    borderWidth: 2,
    borderColor: C.white,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  roadsideCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingVertical: 14,
  },
  roadsideCircle: {
    width: 124,
    height: 124,
    borderRadius: 62,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: C.accent,
    shadowOpacity: 0.35,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 4 },
  },
  roadsideTag: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: R.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  vQuickPillActive: {
    backgroundColor: C.accent,
    borderColor: C.ink,
  },
  vCard: {
    backgroundColor: C.ink,
    borderRadius: 32,
    padding: 14,
    height: 380,
    justifyContent: 'space-between',
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: C.white,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  vBgImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  vScrimTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 90,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  vFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(15, 16, 18, 0.92)',
    borderRadius: 26,
    padding: 10,
    paddingLeft: 18,
    zIndex: 2,
  },
  vActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.accent,
    borderRadius: R.pill,
    paddingLeft: 16,
    paddingRight: 6,
    height: 46,
  },
  vActionArrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPin: { position: 'absolute', top: '50%', left: '50%', marginLeft: -21, marginTop: -62, alignItems: 'center' },
  pinHead: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.white, borderWidth: 1.5, borderColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  pinStem: { width: 2, height: 20, backgroundColor: C.ink },
  searchWrap: { position: 'absolute', left: 18, right: 18, top: 0, gap: 8 },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.white, paddingHorizontal: 16, height: 48 },
  searchInput: { flex: 1, fontFamily: F.medium, fontSize: 15, color: C.ink },
  results: { backgroundColor: C.white, borderRadius: 24, paddingVertical: 6 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  resultIcon: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  progress: { flexDirection: 'row', gap: 6, marginBottom: 18, marginTop: 4 },
  progressBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: '#D6D6D6' },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  routeDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: C.ink, borderWidth: 3, borderColor: C.soft, marginHorizontal: 7 },
  routeFlag: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  routeLine: { position: 'absolute', left: 31.5, top: 50, bottom: 50, width: 1, borderLeftWidth: 1.5, borderColor: C.faint, borderStyle: 'dashed' },
  tipIcon: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  offerInput: { fontFamily: F.semi, fontSize: 36, color: C.ink, minWidth: 120, textAlign: 'center', letterSpacing: -1, padding: 0 },
  offer: { backgroundColor: C.soft, borderRadius: R.tile, padding: 14, gap: 12 },
  miniStat: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.white, borderRadius: R.pill, paddingHorizontal: 12, height: 34 },
  codeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.soft, borderRadius: R.tile, padding: 16 },
  code: { fontFamily: F.bold, fontSize: 32, letterSpacing: 6, color: C.ink },
  thumb: { width: 84, height: 84, borderRadius: R.sm, backgroundColor: C.soft },
  doneIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  refPill: { flex: 1, backgroundColor: C.white, paddingHorizontal: 16, height: 48, justifyContent: 'center', alignItems: 'center' },
  histIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  histThumb: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.soft },
});
