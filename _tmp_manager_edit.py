import io

path = 'src/features/manager/ManagerWorkspace.tsx'
src = io.open(path, encoding='utf-8').read()


def cut(text, start, end):
    i = text.index(start)
    j = text.index(end, i)
    return text[:i] + text[j:]


def swap(text, start, end, replacement):
    i = text.index(start)
    j = text.index(end, i)
    return text[:i] + replacement + text[j:]


# 1. Slots & Operations page
src = cut(src, "        {/* 2. SLOTS & PARKING MANAGEMENT */}", "        {/* 3. BOOKING & VEHICLE MANAGEMENT */}")
# 2. Bookings & Vehicles page
src = cut(src, "        {/* 3. BOOKING & VEHICLE MANAGEMENT */}", "        {/* 4. RTSP CAMERAS & ANPR */}")
# 3. Finance page + Reports & Analytics page
src = cut(src, "        {/* 5. FINANCIAL OPERATIONS */}", "        {/* 6. OVERSTAY MONITORING */}")
# 4. Time Monitoring page
src = swap(
    src,
    "        {/* 6. OVERSTAY MONITORING */}",
    "        {/* 7. OCCUPANCY & SLOT CONFLICTS */}",
    """        {/* 5. TIME MONITORING */}
        {section === 'time' && (
          <ManagerTimePanel
            locations={assignedLocations.map((l) => ({
              id: l.id,
              code: l.code,
              name: l.name,
            }))}
          />
        )}

""",
)
# 5. Occupancy & conflicts page
src = cut(src, "        {/* 7. OCCUPANCY & SLOT CONFLICTS */}", "        {/* 8. REQUESTS */}")
# 6. Reports & Feedback + Settings & Profile pages
src = swap(
    src,
    "        {/* 8. REQUESTS */}",
    "            </main>",
    """        {/* 6. REPORTS & FEEDBACK */}
        {section === 'feedback' && (
          <ManagerFeedbackPanel
            locations={assignedLocations.map((l) => ({
              id: l.id,
              code: l.code,
              name: l.name,
            }))}
          />
        )}

        {/* 7. SETTINGS & PROFILE */}
        {section === 'settings' && <ManagerSettingsPanel />}
""",
)
# 7. Remove the bay inspector slide-over (it belonged to the removed slots page)
i = src.index("      {/* Parking bay inspector: a slide-over that keeps status changes deliberate. */}")
src = src[:i] + "    </div>\n  );\n}\n"

# 8. Remove unused slot and gate handlers
src = cut(src, "  const handleSlotOverride = async (", "  const handleVerifyEntry = async (bookingId: number) => {")
src = cut(src, "  const handleVerifyEntry = async (bookingId: number) => {", "  const handleReviewCctvEvent = async (eventId: number,")
src = cut(src, "  const handleCreateReport = async (e: React.FormEvent) => {", "  // Camera CRUD handlers")

# 9. Remove the slot loader and the demo bay overlay helper
src = swap(
    src,
    "  const loadSlotsForLocation = useCallback(",
    "  // The Ctrl+K quick switcher can change the active facility from anywhere.",
    """  useEffect(() => {
    void loadDashboardAndAll();
  }, [loadDashboardAndAll]);

""",
)
src = cut(
    src,
    "  // Demo simulation uses the real slot codes so it can flip bays in place.",
    "  const [selectedCamera, setSelectedCamera] = useState<CameraRecord | null>(null);",
)

io.open(path, 'w', encoding='utf-8', newline='\n').write(src)
print('done', len(src))
