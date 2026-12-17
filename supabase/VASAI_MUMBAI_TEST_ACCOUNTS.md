# Vasai–Mumbai test data

Run `supabase/seed_vasai_mumbai_demo.sql` once against the app database:

```bash
psql "$DATABASE_URL" -f supabase/seed_vasai_mumbai_demo.sql
```

Or paste the file into the Supabase SQL editor. The script is repeatable.

**Password for every account below: `Slotix@123`**

The script also removes the old placeholder locations (Times Square, Marina,
ANPR Test Facility, Demo Parking, and other non-local demo rows) together with
their test bookings.

## 15 parking admins (one per location)

| # | Location | City | Code | Admin email | Slots | Rate |
|---|----------|------|------|-------------|-------|------|
| 1 | Vasai West Station Parking | Vasai | VASAI-01 | vasai01.admin@slotix.test | 40 | ₹30/hr |
| 2 | Vasai Road East Market Parking | Vasai | VASAI-02 | vasai02.admin@slotix.test | 32 | ₹25/hr |
| 3 | Vasai City Mall Basement Parking | Vasai | VASAI-03 | vasai03.admin@slotix.test | 48 | ₹40/hr |
| 4 | Evershine City Parking | Vasai | VASAI-04 | vasai04.admin@slotix.test | 28 | ₹20/hr |
| 5 | Vasai Gaon Church Street Parking | Vasai | VASAI-05 | vasai05.admin@slotix.test | 24 | ₹22/hr |
| 6 | Virar West Railway Plaza Parking | Virar | VIRAR-01 | virar01.admin@slotix.test | 44 | ₹30/hr |
| 7 | Virar East Global City Parking | Virar | VIRAR-02 | virar02.admin@slotix.test | 36 | ₹25/hr |
| 8 | Bolinj Mandir Road Parking | Virar | VIRAR-03 | virar03.admin@slotix.test | 22 | ₹18/hr |
| 9 | Nalasopara West Station Parking | Nalasopara | NALASOPARA-01 | nalasopara01.admin@slotix.test | 34 | ₹25/hr |
| 10 | Nalasopara East Achole Road Parking | Nalasopara | NALASOPARA-02 | nalasopara02.admin@slotix.test | 26 | ₹20/hr |
| 11 | Mira Road Station West Parking | Mira Road | MIRA-01 | mira01.admin@slotix.test | 42 | ₹30/hr |
| 12 | Mira Road Bhakti Park Parking | Mira Road | MIRA-02 | mira02.admin@slotix.test | 30 | ₹22/hr |
| 13 | Bhayandar West Station Road Parking | Bhayandar | BHAYANDAR-01 | bhayandar01.admin@slotix.test | 38 | ₹28/hr |
| 14 | Bhayandar East Maxus Mall Parking | Bhayandar | BHAYANDAR-02 | bhayandar02.admin@slotix.test | 46 | ₹35/hr |
| 15 | Naigaon East Highway Parking | Naigaon | NAIGAON-01 | naigaon01.admin@slotix.test | 24 | ₹18/hr |

## 10 parking managers

| # | Location | Manager email |
|---|----------|---------------|
| 1 | VASAI-01 | vasai01.manager@slotix.test |
| 2 | VASAI-02 | vasai02.manager@slotix.test |
| 3 | VASAI-03 | vasai03.manager@slotix.test |
| 4 | VASAI-04 | vasai04.manager@slotix.test |
| 5 | VASAI-05 | vasai05.manager@slotix.test |
| 6 | VIRAR-01 | virar01.manager@slotix.test |
| 7 | VIRAR-02 | virar02.manager@slotix.test |
| 8 | VIRAR-03 | virar03.manager@slotix.test |
| 9 | NALASOPARA-01 | nalasopara01.manager@slotix.test |
| 10 | NALASOPARA-02 | nalasopara02.manager@slotix.test |

## 20 normal users

Each user has one registered vehicle (MH 04 / MH 48 plate).

| # | Name | Email | # | Name | Email |
|---|------|-------|---|------|-------|
| 1 | Aarav Sharma | user01@slotix.test | 11 | Arjun Kadam | user11@slotix.test |
| 2 | Isha Verma | user02@slotix.test | 12 | Payal Deshmukh | user12@slotix.test |
| 3 | Kabir Malhotra | user03@slotix.test | 13 | Omkar Jadhav | user13@slotix.test |
| 4 | Riya Kapoor | user04@slotix.test | 14 | Kiran Salvi | user14@slotix.test |
| 5 | Aditya Rao | user05@slotix.test | 15 | Harsh Vardhan | user15@slotix.test |
| 6 | Tanvi Bhatt | user06@slotix.test | 16 | Diya Fernandes | user16@slotix.test |
| 7 | Yash Chauhan | user07@slotix.test | 17 | Sahil Ansari | user17@slotix.test |
| 8 | Nisha Menon | user08@slotix.test | 18 | Anjali Bhosale | user18@slotix.test |
| 9 | Rohan Tiwari | user09@slotix.test | 19 | Vivek Ghosh | user19@slotix.test |
| 10 | Sneha Iyer | user10@slotix.test | 20 | Zoya Khan | user20@slotix.test |

## What each account sees

- **Admin** → Admin console, opened on their own facility (the facility
  switcher still lists every location).
- **Manager** → Manager console scoped to their one assigned facility,
  including Time Monitoring, Pay Later confirmation and live timers.
- **Normal user** → Customer portal, with all 15 Vasai–Mumbai pins on Discover.
