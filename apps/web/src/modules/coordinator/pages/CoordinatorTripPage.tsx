import { useFeedback } from '../../../components/useFeedback';
import TripPlanReadView from './TripPlanReadView';
import { allocateCrew, crewQuota, type SelectedCrew } from '../../trips/utils/allocate-crew';
import TripStatusBar from './TripStatusBar';
import {
  ArrowLeftIcon,
  CarIcon,
  TeamIcon,
  SendIcon,
  CheckIcon,
  UserIcon,
  SaveIcon,
  WarningIcon,
  CheckCircleIcon,
} from '../../../components/ui/icons';
import dayjs from "dayjs";
import { useEffect, useRef, useState } from "react";
import { vehicleClassNames, type VehicleClass } from "@my-project/shared";
import { useOutletContext, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, DatePicker, TimePicker, Empty, Input, InputNumber, Modal, Select, Tag, Typography,  } from "../../../components/ui";
import { useTripDetailQuery } from "../../trips/hooks/use-trip-detail-query";
import { useTripPlanOptionsQuery } from "../../trips/hooks/use-trip-plan-options-query";
import { useTripAssignmentsQuery } from "../../trips/hooks/use-trip-assignments-query";
import {
  saveTripPlan,
  saveTripAssignments,
  submitTripPlan,
} from "../../trips/api/trips.api";
import { vehiclePlaceText } from "../../trips/utils/vehicle-place";
import { inputToUtc, utcToInput } from "../../trips/utils/trip-time.utils";
import { tripScheduleSchema } from "../../trips/schemas/trip-plan.schema";
import { tripQueryKeys } from "../../trips/constants/trip-query-keys";
import type {
  TripAssignmentsInput,
  TripPlanLegInput,
} from "../../trips/types/trip.types";
import { useAuth } from "../../../features/auth/hooks/useAuth";
import { errorMessage } from "../../../features/tracking/tracking.api";
import { reportOperationalError } from "../../../features/notifications/reportOperationalError";
import TripRoutePlanner from "../maps/TripRoutePlanner";
import { tripLoadError } from "./trip-error";
import { isValidTripId } from "../../trips/utils/trip-detail.utils";
import TripOrderSidebar from "./TripOrderSidebar";
type FleetDraft = TripAssignmentsInput["vehicles"];
type AssignmentStep = "VEHICLE" | "DRIVER" | "ESCORT";
export default function CoordinatorTripPage() {
  const { tripId = "" } = useParams();
  const valid = isValidTripId(tripId);
  useEffect(() => {
    if (!valid) reportOperationalError("ID chuyến không hợp lệ.");
  }, [valid]);
  return valid ? (
    <TripWorkspace key={tripId} id={tripId} />
  ) : (
    <p role="status" className="trip-load-failure">Đường dẫn chuyến không hợp lệ.</p>
  );
}

function validateFleetCrew(fleet: FleetDraft): string {
  if (!fleet.length) return "Chưa chọn phương tiện.";
  const people = new Set<string>();
  for (const vehicle of fleet) {
    const drivers = vehicle.crew.filter(
      (person) => person.role === "DRIVER",
    ).length;
    const escorts = vehicle.crew.filter(
      (person) => person.role === "ESCORT",
    ).length;
    if (drivers < 1 || drivers > 2) return "Mỗi xe cần từ 1 đến 2 tài xế.";
    if (escorts < 1 || escorts > 2) return "Mỗi xe cần từ 1 đến 2 hộ tống.";
    for (const person of vehicle.crew) {
      if (people.has(person.userId))
        return "Một người chỉ được phân công cho một xe trong chuyến.";
      people.add(person.userId);
    }
  }
  return "";
}

function validateVehicleSelection(
  fleet: FleetDraft,
  requiredHorseCount: number,
  options: { id: string; capacityStalls: number }[],
): string {
  if (!fleet.length) return "Chưa chọn phương tiện.";
  if (!requiredHorseCount) return "Đơn chưa có ngựa NORMAL để bố trí.";
  let total = 0;
  for (const vehicle of fleet) {
    const capacity = options.find(
      (item) => item.id === vehicle.vehicleId,
    )?.capacityStalls;
    if (!capacity) return `Không tìm thấy xe ${vehicle.vehicleId}.`;
    if (!Number.isInteger(vehicle.horseCount) || vehicle.horseCount < 1)
      return "Số ngựa trên mỗi xe phải là số nguyên dương.";
    if (vehicle.horseCount > capacity)
      return `Xe ${vehicle.vehicleId} vượt sức chứa.`;
    total += vehicle.horseCount;
  }
  return total === requiredHorseCount
    ? ""
    : `Cần bố trí đúng ${requiredHorseCount} ngựa; hiện tại đã bố trí ${total}.`;
}

function validateFleetDraft(
  fleet: FleetDraft,
  requiredHorseCount: number,
  options: { id: string; capacityStalls: number }[],
): string {
  return (
    validateVehicleSelection(fleet, requiredHorseCount, options) ||
    validateFleetCrew(fleet)
  );
}

function validateCrewRoleSelection(
  role: "DRIVER" | "ESCORT",
  vehicleCount: number,
  people: SelectedCrew,
): string {
  if (!vehicleCount) return "Hãy chọn phương tiện trước.";
  if (new Set(people.map((person) => person.userId)).size !== people.length)
    return "Mỗi người chỉ được phân công một lần.";
  const count = people.filter((person) => person.role === role).length;
  const label = role === "DRIVER" ? "tài xế" : "hộ tống";
  if (count < vehicleCount)
    return `Chọn ít nhất ${vehicleCount} ${label} cho ${vehicleCount} xe.`;
  if (count > vehicleCount * 2)
    return `Tối đa ${vehicleCount * 2} ${label} cho ${vehicleCount} xe.`;
  return "";
}

/** Xếp xe cùng khoảng cách: xe vừa đủ chỗ trước, rồi xe thừa chỗ ít; không xe nào đủ thì xe lớn trước. */
const spareStalls = (horses: number) => (capacity: number) => capacity >= horses ? capacity - horses : 1000 - capacity;

function TripWorkspace({ id }: { id: string }) {
  const [legs, setLegs] = useState<TripPlanLegInput[]>([]);
  const legsRef = useRef(legs);
  legsRef.current = legs;
  // Xe và người rảnh xét theo giờ đang nhập, không đợi lưu kế hoạch.
  const departure = inputToUtc(legs[0]?.plannedDepartureAt || ""), arrival = inputToUtc(legs[legs.length - 1]?.plannedArrivalAt || "");
  const hours = Date.parse(arrival) > Date.parse(departure) ? { departure, arrival } : undefined;
  const detail = useTripDetailQuery(id),
    options = useTripPlanOptionsQuery(id, hours, detail.data?.routePlanRevision),
    crew = useTripAssignmentsQuery(id, hours);
  const { account } = useAuth();
  const qc = useQueryClient();
  const { message } = useFeedback();
  const { setDirty, go } = useOutletContext<{
    setDirty: (v: boolean) => void;
    go: (p: string) => void;
  }>();
  const [fleet, setFleet] = useState<FleetDraft>([]);
  const [changed, setChanged] = useState(false),
    [assignmentChanged, setAssignmentChanged] = useState(false),
    [routeChanged, setRouteChanged] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [assignmentOpen, setAssignmentOpen] = useState(false),
    [assignmentStep, setAssignmentStep] = useState<AssignmentStep>("VEHICLE"),
    [search, setSearch] = useState("");
  const [pendingFleet, setPendingFleet] = useState<FleetDraft>([]);
  const [selectedCrew, setSelectedCrew] = useState<SelectedCrew>([]);
  const [pendingCrew, setPendingCrew] = useState<SelectedCrew>([]);
  const [vehiclePage, setVehiclePage] = useState(1);
  const vehiclePageSize = 12;
  const [vehicleStatus, setVehicleStatus] = useState("ALL");
  const [vehicleGarage, setVehicleGarage] = useState("ALL");
  const [vehicleType, setVehicleType] = useState("ALL");
  const [vehicleCapacity, setVehicleCapacity] = useState<number | null>(null);
  const [crewPages, setCrewPages] = useState({ DRIVER: 1, ESCORT: 1 });
  const [activeCrewRole, setActiveCrewRole] = useState<"DRIVER" | "ESCORT">(
    "DRIVER",
  );
  const [crewStatus, setCrewStatus] = useState("ALL");
  const crewPageSize = 12;
  const dirty = changed || assignmentChanged || routeChanged;
  const resourcesError = options.isError || crew.assignments.isError || crew.options.isError;
  useEffect(() => {
    if (!error) return;
    reportOperationalError(error);
    setError("");
  }, [error]);
  useEffect(() => {
    if (detail.isError) reportOperationalError(tripLoadError(detail.error));
  }, [detail.isError, detail.error]);
  useEffect(() => {
    if (resourcesError) reportOperationalError('Không tải đủ danh mục hoặc phân công. Hãy thử tải lại.');
  }, [resourcesError]);
  useEffect(() => {
    if (!assignmentOpen || (assignmentStep !== "DRIVER" && assignmentStep !== "ESCORT")) return;
    void crew.options.refetch();
    const refreshTimer = window.setInterval(() => void crew.options.refetch(), 15_000);
    return () => window.clearInterval(refreshTimer);
  }, [assignmentOpen, assignmentStep, crew.options.refetch]);
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  useEffect(() => {
    if (detail.data && !changed)
      setLegs(
        detail.data.legs.length
          ? detail.data.legs.map((l) => ({
              id: l.id,
              fromLocationId: l.fromLocationId,
              toLocationId: l.toLocationId,
              plannedDepartureAt: utcToInput(l.plannedDepartureAt),
              plannedArrivalAt: utcToInput(l.plannedArrivalAt),
            }))
          : [
              {
                fromLocationId: "",
                toLocationId: "",
                plannedDepartureAt: "",
                plannedArrivalAt: "",
              },
            ],
      );
  }, [detail.data, changed]);
  useEffect(() => {
    if (crew.assignments.data && !assignmentChanged) {
      setSelectedCrew(crew.assignments.data.items.map(p=>({userId:p.userId,role:p.role})));
      setFleet(
        (crew.assignments.data.vehicles ?? []).map((vehicle) => ({
          vehicleId: vehicle.vehicleId,
          horseCount: vehicle.horseCount ?? 0,
          crew: vehicle.crew.map((person) => ({
            userId: person.userId,
            role: person.role,
          })),
        })),
      );
    }
  }, [crew.assignments.data, assignmentChanged]);
  const editable =
    detail.data?.planStatus === "DRAFT" &&
    ["APPROVED", "PREPARING"].includes(detail.data.orderStatus) &&
    detail.data.legs.every((leg) => leg.status === "NOT_STARTED");
  const crewEditable = editable;
  function update(index: number, patch: Partial<TripPlanLegInput>) {
    setLegs((v) => v.map((l, i) => (i === index ? { ...l, ...patch } : l)));
    setChanged(true);
  }
  async function save(send: boolean) {
    if (!editable || busy) return;
    setError("");
    const currentTrip = detail.data;
    const routePlan = currentTrip?.routePlan;
    if (!routePlan) {
      setError("Hãy xác định và lưu lộ trình trước khi lưu kế hoạch.");
      return;
    }
    if (routeChanged) {
      setError("Lộ trình có thay đổi chưa lưu. Hãy lưu lộ trình trước.");
      return;
    }
    if (!routePlan.selectedRoute) {
      setError("Hãy tính, chọn và lưu một tuyến đường trước.");
      return;
    }
    const schedule = legs[0];
    if (
      !schedule ||
      !Number.isFinite(Date.parse(schedule.plannedDepartureAt)) ||
      !Number.isFinite(Date.parse(schedule.plannedArrivalAt))
    ) {
      setError("Vui lòng nhập đầy đủ Ngày khởi hành dự kiến và Ngày giao dự kiến.");
      return;
    }
    const result = tripScheduleSchema.safeParse({
      plannedDepartureAt: schedule.plannedDepartureAt,
      plannedArrivalAt: schedule.plannedArrivalAt,
      routePlanRevision: currentTrip!.routePlanRevision,
    });
    if (!result.success) {
      setError(result.error.issues.map((i) => i.message).join(" "));
      return;
    }
    let arranged = fleet;
    if (assignmentChanged || send) {
      try { arranged = allocateCrew(fleet,selectedCrew,(crew.assignments.data?.vehicles ?? []).map(v=>({...v,horseCount:v.horseCount ?? 0}))); }
      catch(e) { setError((e as Error).message); return; }
      const fleetError = validateFleetDraft(
        arranged,
        options.data?.requiredHorseCount ?? 0,
        options.data?.vehicles ?? [],
      );
      if (fleetError) {
        setError(fleetError);
        return;
      }
    }
    setBusy(true);
    let planSaved = false;
    let assignmentSaved = false;
    try {
      // Lưu phân công kèm giờ đang nhập: backend xét xe, người rảnh theo đúng giờ này.
      if (assignmentChanged) {
        const savedCrew = await saveTripAssignments(id, {
          vehicles: arranged,
          schedule: {
            plannedDepartureAt: inputToUtc(schedule.plannedDepartureAt),
            plannedArrivalAt: inputToUtc(schedule.plannedArrivalAt),
            routePlanRevision: currentTrip!.routePlanRevision,
          },
        });
        qc.setQueryData(tripQueryKeys.assignments(account?.id, id), savedCrew);
        setAssignmentChanged(false);
        assignmentSaved = true;
      }
      const saved = await saveTripPlan(id, {
        plannedDepartureAt: inputToUtc(schedule.plannedDepartureAt),
        plannedArrivalAt: inputToUtc(schedule.plannedArrivalAt),
        routePlanRevision: currentTrip!.routePlanRevision,
      });
      planSaved = true;
      qc.setQueryData(tripQueryKeys.detail(account?.id, id), saved);
      setChanged(false);
      if (send) {
        const submitted = await submitTripPlan(id);
        qc.setQueryData(tripQueryKeys.detail(account?.id, id), submitted);
      }
      void message.success(
        send ? "Đã lưu và gửi duyệt kế hoạch." : "Đã lưu kế hoạch.",
      );
    } catch (e) {
      setError(
        `${planSaved ? "Kế hoạch đã lưu; bước gửi duyệt chưa thành công. " : assignmentSaved ? "Phân công đã lưu; thời gian kế hoạch chưa được xác nhận. " : ""}${errorMessage(e)}`,
      );
      if (send) void detail.refetch();
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["trips", account?.id, "list"] });
      void detail.refetch();
      void options.refetch();
      void crew.options.refetch();
    }
  }

  if (detail.isPending) return <TripStatusBar loading />;
  if (!detail.data)
    return (
      <div className="trip-load-failure" role="status">
        <div className="hr-action-group">
          <Button onClick={() => go("/coordinator/trips")}>Về danh sách chuyến</Button>
          <Button onClick={() => void detail.refetch()}>Thử lại</Button>
        </div>
      </div>
    );
  const trip = detail.data;
  const resourcesLoading =
    options.isPending || crew.assignments.isPending || crew.options.isPending;
  const personName = (key: string) =>
    crew.options.data?.items.find((p) => p.id === key)?.fullName ||
    crew.assignments.data?.items.find((p) => p.userId === key)?.fullName ||
    key;
  const vehicleName = (key: string) =>
    options.data?.vehicles.find((v) => v.id === key)?.plateOrCode ||
    crew.assignments.data?.vehicles?.find((v) => v.vehicleId === key)
      ?.plateNumber ||
    key;
  const vehicles = options.data?.vehicles || [];
  const normalizedSearch = search.trim().toLocaleLowerCase("vi");
  const garageOptions = [...new Map(vehicles.flatMap((v) => (v.departGarage ? [[v.departGarage.id, v.departGarage.name] as const] : [])))]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi"));
  const spare = spareStalls(options.data?.requiredHorseCount ?? 1);
  // Xe rảnh trong khung giờ của chuyến lên trước, rồi tới xe gần điểm lấy ngựa nhất, rồi xe vừa đủ chỗ.
  const filteredVehicles = vehicles.filter(
    (vehicle) =>
      vehicle.plateOrCode.toLocaleLowerCase("vi").includes(normalizedSearch) &&
      (vehicleStatus === "ALL" || (vehicleStatus === "FREE") === vehicle.selectable) &&
      (vehicleGarage === "ALL" || vehicle.departGarage?.id === vehicleGarage) &&
      (vehicleType === "ALL" || vehicle.vehicleType === vehicleType) &&
      (vehicleCapacity === null || vehicle.capacityStalls >= vehicleCapacity),
  ).sort((a, b) => Number(b.selectable) - Number(a.selectable) || (a.approachKm ?? Infinity) - (b.approachKm ?? Infinity) || spare(a.capacityStalls) - spare(b.capacityStalls));
  const knownCrew = [...(crew.options.data?.items ?? [])];
  for (const assigned of crew.assignments.data?.items ?? []) {
    if (!knownCrew.some((person) => person.id === assigned.userId))
      knownCrew.push({
        id: assigned.userId,
        fullName: assigned.fullName,
        crewType: assigned.crewType,
        workStatus: assigned.workStatus,
        selectable: false,
        lastLocation: null,
      });
  }
  const filteredCrew = knownCrew.filter((person) =>
    person.fullName.toLocaleLowerCase("vi").includes(normalizedSearch),
  );
  const visibleCrew = filteredCrew.filter(
    (person) =>
      person.crewType === activeCrewRole &&
      (crewStatus === "ALL" || (crewStatus === "FREE") === person.selectable),
  );
  const pendingRoster = pendingCrew;
  const allPendingCrew = pendingCrew;
  const requiredHorseCount = options.data?.requiredHorseCount ?? 0;
  const currentVehicleError = validateVehicleSelection(
    fleet,
    requiredHorseCount,
    vehicles,
  );
  const assignedVehicleCount = fleet.length;
  const allocatedHorseCount = fleet.reduce(
    (total, vehicle) => total + vehicle.horseCount,
    0,
  );
  const vehiclesComplete =
    assignedVehicleCount > 0 &&
    allocatedHorseCount === requiredHorseCount &&
    !currentVehicleError;
  const assignedVehicleNames = fleet.map((vehicle) =>
    vehicleName(vehicle.vehicleId),
  );
  const roster = selectedCrew;
  const rosterNames = (role: "DRIVER" | "ESCORT") =>
    roster
      .filter((item) => item.role === role)
      .map((item) => personName(item.userId));
  const driverNames = rosterNames("DRIVER");
  const escortNames = rosterNames("ESCORT");
  const crewComplete = !crewQuota(fleet.length,selectedCrew);
  const driverComplete = !validateCrewRoleSelection("DRIVER", fleet.length, selectedCrew);
  const escortComplete = !validateCrewRoleSelection("ESCORT", fleet.length, selectedCrew);
  const currentCrewError = crewQuota(fleet.length, selectedCrew);
  const assignmentError = currentVehicleError || currentCrewError
    ? currentVehicleError || currentCrewError
    : validateFleetCrew(
        allocateCrew(
          fleet,
          selectedCrew,
          (crew.assignments.data?.vehicles ?? []).map((vehicle) => ({
            ...vehicle,
            horseCount: vehicle.horseCount ?? 0,
          })),
        ),
      );
  const assignmentComplete = !assignmentError;
  const pendingVehicleError = validateVehicleSelection(
    pendingFleet,
    requiredHorseCount,
    vehicles,
  );
  const pendingDriverError = validateCrewRoleSelection(
    "DRIVER",
    pendingFleet.length,
    pendingCrew,
  );
  const pendingEscortError = validateCrewRoleSelection(
    "ESCORT",
    pendingFleet.length,
    pendingCrew,
  );
  const pendingCrewError = crewQuota(pendingFleet.length, pendingCrew);
  const pendingFleetPreview = !pendingVehicleError && !pendingCrewError
    ? allocateCrew(
        pendingFleet,
        pendingCrew,
        fleet.map((vehicle) => ({
          ...vehicle,
          crew: vehicle.crew.map((person) => ({ ...person })),
        })),
      )
    : null;
  const pendingAssignmentError = pendingVehicleError || pendingCrewError ||
    (pendingFleetPreview ? validateFleetCrew(pendingFleetPreview) : "");
  const canAdvanceAssignmentStep = assignmentStep === "VEHICLE"
    ? !pendingVehicleError
    : assignmentStep === "DRIVER"
      ? !pendingDriverError
      : false;
  const assignmentSteps: { key: AssignmentStep; label: string }[] = [
    { key: "VEHICLE", label: "Phương tiện" },
    { key: "DRIVER", label: "Tài xế" },
    { key: "ESCORT", label: "Hộ tống" },
  ];
  const schedule = legs[0];
  const scheduleReversed =
    !!schedule &&
    Date.parse(schedule.plannedArrivalAt) <=
      Date.parse(schedule.plannedDepartureAt);
  const scheduleComplete =
    !!schedule &&
    Number.isFinite(Date.parse(schedule.plannedDepartureAt)) &&
    Number.isFinite(Date.parse(schedule.plannedArrivalAt)) &&
    !scheduleReversed;

  const serverBlockers = assignmentChanged
    ? []
    : (crew.assignments.data?.crewReadiness.blockers ?? []);
  const readinessIssues = [
    ...serverBlockers.map((b) => ({
      key: b.code + (b.userId || ""),
      text: b.message,
    })),
    ...(assignmentChanged && !crewComplete
      ? [
          {
            key: "LOCAL_CREW_INCOMPLETE",
            text: crewQuota(fleet.length,selectedCrew),
          },
        ]
      : []),
    ...(scheduleReversed
      ? [
          {
            key: "SCHEDULE_REVERSED",
            text: "Ngày giờ giao dự kiến phải sau ngày giờ khởi hành dự kiến.",
          },
        ]
      : !scheduleComplete
      ? [
          {
            key: "SCHEDULE_INCOMPLETE",
            text: "Chưa nhập đầy đủ Ngày khởi hành dự kiến và Ngày giao dự kiến.",
          },
        ]
      : []),
    ...(!trip.routePlan
      ? [{ key: "ROUTE_PLAN_MISSING", text: "Chưa lưu lộ trình." }]
      : !trip.routePlan.selectedRoute
        ? [
            {
              key: "ROUTE_NOT_SELECTED",
              text: "Chưa tính và chọn tuyến đường.",
            },
          ]
        : routeChanged
          ? [{ key: "ROUTE_UNSAVED", text: "Lộ trình có thay đổi chưa lưu." }]
          : []),
  ];
  const submitBlocked = readinessIssues.length > 0;

  function openAssignmentPicker() {
    setPendingFleet(
      fleet.map((vehicle) => ({
        ...vehicle,
        crew: vehicle.crew.map((person) => ({ ...person })),
      })),
    );
    setPendingCrew(selectedCrew.map((person) => ({ ...person })));
    setAssignmentStep("VEHICLE");
    setActiveCrewRole("DRIVER");
    setSearch("");
    setVehiclePage(1);
    setCrewPages({ DRIVER: 1, ESCORT: 1 });
    setVehicleStatus("ALL");
    setVehicleGarage("ALL");
    setVehicleType("ALL");
    setVehicleCapacity(null);
    setCrewStatus("ALL");
    setAssignmentOpen(true);
  }

  function goToAssignmentStep(step: AssignmentStep) {
    if (step === "DRIVER" && pendingVehicleError) return;
    if (step === "ESCORT" && (pendingVehicleError || pendingDriverError)) return;
    setAssignmentStep(step);
    if (step === "DRIVER" || step === "ESCORT") setActiveCrewRole(step);
    setSearch("");
  }

  function finishAssignment() {
    if (!editable || !pendingFleetPreview || pendingAssignmentError) return;
    setFleet(pendingFleetPreview);
    setSelectedCrew(pendingCrew.map((person) => ({ ...person })));
    setAssignmentChanged(true);
    setAssignmentOpen(false);
    setError("");
  }

  return (
    <div className="trip-detail-page trip-detail-professional">
      <div className="trip-detail-toolbar">
        <Button
          icon={<ArrowLeftIcon />}
          onClick={() => go("/coordinator/trips")}
        >
          Danh sách chuyến
        </Button>
        <TripStatusBar orderStatus={trip.orderStatus} planStatus={trip.planStatus} />
      </div>
      {!editable && (
        <Alert
          type="info"
          showIcon
          message="Kế hoạch đang ở chế độ chỉ xem"
          description="Kế hoạch chờ duyệt hoặc đã duyệt được xem dưới dạng tóm tắt. Nếu cần chỉnh sửa, liên hệ quản lý để xử lý kế hoạch."
        />
      )}
      {trip.returnReason && (
        <Alert type="warning" message={`Lý do trả lại: ${trip.returnReason}`} />
      )}
      {resourcesError && <div className="trip-resource-error" role="status"><Button size="small" aria-label="Thử tải lại danh mục và phân công" onClick={() => {
        void options.refetch();
        void crew.assignments.refetch();
        void crew.options.refetch();
      }}>Thử lại</Button></div>}
      <div className="planning-workspace">
        <main className="route-workspace">{!editable ? <TripPlanReadView trip={trip} assignments={crew.assignments.data}/> : <>
          <Card className="route-planner-card">
            <div className="section-heading">
              <div>
                <Typography.Text className="route-planner-eyebrow">
                  LẬP LỘ TRÌNH
                </Typography.Text>
                <Typography.Title level={3}>
                  Thiết lập lộ trình vận chuyển
                </Typography.Title>
                <Typography.Text type="secondary">
                  Xác nhận điểm gửi và điểm nhận từ đơn, thêm các điểm nghỉ, sau
                  đó tính tuyến và lưu lộ trình.
                </Typography.Text>
              </div>
            </div>
            <ol
              className="route-planner-flow"
              aria-label="Các bước lập lộ trình"
            >
              <li>Xác nhận hai đầu</li>
              <li>Thêm điểm nghỉ</li>
              <li>Chọn tuyến</li>
              <li>Lưu lộ trình</li>
            </ol>
            <TripRoutePlanner
              tripId={id}
              originAddress={trip.originAddress}
              destinationAddress={trip.destinationAddress}
              initialPlan={trip.routePlan}
              initialRevision={trip.routePlanRevision}
              readOnly={!editable}
              onDirtyChange={setRouteChanged}
              needsSchedule={!trip.plannedDepartureAt || !trip.plannedArrivalAt}
              onSchedule={(departureAt, arrivalAt, onlyIfEmpty) => {
                if (onlyIfEmpty && (legsRef.current[0]?.plannedDepartureAt || legsRef.current[0]?.plannedArrivalAt)) return;
                // Lịch tự lập điền sẵn vào thời gian dự kiến; điều phối viên vẫn sửa được trước khi lưu kế hoạch.
                setLegs((current) => {
                  const first = current[0] ?? { fromLocationId: "", toLocationId: "", plannedDepartureAt: "", plannedArrivalAt: "" };
                  return [{ ...first, plannedDepartureAt: utcToInput(departureAt), plannedArrivalAt: utcToInput(arrivalAt) }, ...current.slice(1)];
                });
                setChanged(true);
              }}
              onSaved={(routePlan, routePlanRevision) => {
                qc.setQueryData(
                  tripQueryKeys.detail(account?.id, id),
                  (current: typeof trip | undefined) =>
                    current
                      ? { ...current, routePlan, routePlanRevision }
                      : current,
                );
                setChanged(true);
              }}
            />
          </Card>

          <Card className="assignment-panel">
            <div className="section-heading">
              <div>
                <Typography.Title level={3}>
                  Phân công phương tiện & nhân sự
                </Typography.Title>
                <Typography.Text type="secondary">
                  Chọn xe, tài xế và hộ tống phù hợp cho chuyến vận chuyển.
                </Typography.Text>
              </div>
            </div>
            <div className="assignment-panel-grid assignment-checklist-grid">
              <section className="assignment-resource assignment-checklist-item">
                <div className="assignment-resource-heading">
                  <span className="assignment-resource-icon"><CarIcon /></span>
                  <h4>Phương tiện</h4>
                  <Tag className={vehiclesComplete ? "assignment-status is-ready" : "assignment-status is-pending"}>
                    {vehiclesComplete ? "Đã chọn đủ" : "Cần chọn"}
                  </Tag>
                </div>
                <div className="assignment-resource-body">
                  <strong className={vehiclesComplete ? "" : "assignment-placeholder"}>
                    {assignedVehicleNames.join(", ") || "Chưa chọn xe"}
                  </strong>
                  <p>{vehiclesComplete ? `${allocatedHorseCount}/${requiredHorseCount} ngựa đã được bố trí.` : `Chọn xe để chở đủ ${requiredHorseCount} ngựa.`}</p>
                </div>
              </section>
              <section className="assignment-resource assignment-checklist-item">
                <div className="assignment-resource-heading">
                  <span className="assignment-resource-icon"><TeamIcon /></span>
                  <h4>Tài xế</h4>
                  <Tag className={driverComplete ? "assignment-status is-ready" : "assignment-status is-pending"}>
                    {driverComplete ? "Đã chọn đủ" : "Cần chọn"}
                  </Tag>
                </div>
                <div className="assignment-resource-body">
                  <strong className={driverComplete ? "" : "assignment-placeholder"}>
                    {driverNames.join(", ") || "Chưa chọn tài xế"}
                  </strong>
                  <p>{fleet.length ? `${driverNames.length}/${fleet.length} tài xế tối thiểu.` : "Chọn phương tiện trước để biết số tài xế cần có."}</p>
                </div>
              </section>
              <section className="assignment-resource assignment-checklist-item">
                <div className="assignment-resource-heading">
                  <span className="assignment-resource-icon"><UserIcon /></span>
                  <h4>Hộ tống</h4>
                  <Tag className={escortComplete ? "assignment-status is-ready" : "assignment-status is-pending"}>
                    {escortComplete ? "Đã chọn đủ" : "Cần chọn"}
                  </Tag>
                </div>
                <div className="assignment-resource-body">
                  <strong className={escortComplete ? "" : "assignment-placeholder"}>
                    {escortNames.join(", ") || "Chưa chọn hộ tống"}
                  </strong>
                  <p>{fleet.length ? `${escortNames.length}/${fleet.length} hộ tống tối thiểu.` : "Chọn phương tiện trước để biết số hộ tống cần có."}</p>
                </div>
              </section>
            </div>
            <div className="assignment-panel-action">
              <p>{assignmentComplete ? "Đã đủ xe, tài xế và hộ tống cho chuyến đi." : "Hoàn tất cả ba mục trong cùng một bước phân công để tiếp tục."}</p>
              <Button
                type="primary"
                className="assignment-open-button"
                block
                disabled={!crewEditable || busy || resourcesLoading || options.isError || crew.assignments.isError || crew.options.isError || !requiredHorseCount}
                onClick={openAssignmentPicker}
              >
                {assignmentComplete ? "Cập nhật phân công" : "Phân công xe & nhân sự"}
              </Button>
            </div>
          </Card>
          <Card className="departure-panel">
            <div className="section-heading">
              <div>
                <Typography.Title level={3}>Thời gian dự kiến</Typography.Title>
                <Typography.Text type="secondary">
                  Giờ Việt Nam (UTC+7). Cùng ngày vẫn hợp lệ nếu giờ giao sau giờ khởi hành.
                </Typography.Text>
              </div>
            </div>
            {legs.length === 0 && (
              <Empty description="Thêm chặng để đặt lịch khởi hành" />
            )}
            {legs.map((leg, i) => (
              <div className="departure-timeline" key={leg.id || i}>
                {legs.length > 1 && (
                  <div className="departure-leg-title">Chặng {i + 1}</div>
                )}
                <section
                  className="departure-milestone departure-milestone-start"
                  aria-label={`Ngày khởi hành dự kiến chặng ${i + 1}`}
                >
                  <h4>Ngày khởi hành dự kiến</h4>
                  <div className="departure-time-fields">
                    <label>
                      Ngày
                      <DatePicker
                        aria-label={`Ngày khởi hành chặng ${i + 1}`}
                        placeholder="Chọn ngày"
                        format="DD/MM/YYYY"
                        value={
                          leg.plannedDepartureAt
                            ? dayjs(leg.plannedDepartureAt)
                            : null
                        }
                        disabled={!editable || busy}
                        disabledDate={(date) =>
                          Boolean(
                            leg.plannedArrivalAt &&
                              date.isAfter(dayjs(leg.plannedArrivalAt), "day"),
                          )
                        }
                        onChange={(v) =>
                          update(i, {
                            plannedDepartureAt: v
                              ? v.format("YYYY-MM-DD") +
                                "T" +
                                (leg.plannedDepartureAt.split("T")[1] ||
                                  "00:00")
                              : "",
                          })
                        }
                      />
                    </label>
                    <label>
                      Giờ
                      <TimePicker
                        popupClassName="departure-time-popup"
                        aria-label={`Giờ khởi hành chặng ${i + 1}`}
                        placeholder="Chọn giờ"
                        format="HH:mm"
                        minuteStep={15}
                        value={
                          leg.plannedDepartureAt
                            ? dayjs(leg.plannedDepartureAt)
                            : null
                        }
                        disabled={!editable || busy || !leg.plannedDepartureAt}
                        onChange={(v) =>
                          update(i, {
                            plannedDepartureAt: v
                              ? leg.plannedDepartureAt.split("T")[0] +
                                "T" +
                                v.format("HH:mm")
                              : "",
                          })
                        }
                      />
                    </label>
                  </div>
                </section>
                <section
                  className="departure-milestone departure-milestone-end"
                  aria-label={`Ngày giao dự kiến chặng ${i + 1}`}
                >
                  <h4>Ngày giao dự kiến</h4>
                  <div className="departure-time-fields">
                    <label>
                      Ngày
                      <DatePicker
                        aria-label={`Ngày giao dự kiến chặng ${i + 1}`}
                        placeholder="Chọn ngày"
                        format="DD/MM/YYYY"
                        value={
                          leg.plannedArrivalAt
                            ? dayjs(leg.plannedArrivalAt)
                            : null
                        }
                        disabled={!editable || busy}
                        disabledDate={(date) =>
                          Boolean(
                            leg.plannedDepartureAt &&
                              date.isBefore(dayjs(leg.plannedDepartureAt), "day"),
                          )
                        }
                        onChange={(v) =>
                          update(i, {
                            plannedArrivalAt: v
                              ? v.format("YYYY-MM-DD") +
                                "T" +
                                (leg.plannedArrivalAt.split("T")[1] || "00:00")
                              : "",
                          })
                        }
                      />
                    </label>
                    <label>
                      Giờ
                      <TimePicker
                        popupClassName="departure-time-popup"
                        aria-label={`Giờ giao dự kiến chặng ${i + 1}`}
                        placeholder="Chọn giờ"
                        format="HH:mm"
                        minuteStep={15}
                        value={
                          leg.plannedArrivalAt
                            ? dayjs(leg.plannedArrivalAt)
                            : null
                        }
                        disabled={!editable || busy || !leg.plannedArrivalAt}
                        onChange={(v) =>
                          update(i, {
                            plannedArrivalAt: v
                              ? leg.plannedArrivalAt.split("T")[0] +
                                "T" +
                                v.format("HH:mm")
                              : "",
                          })
                        }
                      />
                    </label>
                  </div>
                </section>
              </div>
            ))}
          </Card>
        </>}</main>
        <aside className="planning-sidebar planning-context-column">
          <details open={editable}><summary>Thông tin đơn vận chuyển</summary><TripOrderSidebar orderId={trip.orderId} /></details>
        </aside>
      </div>
      {trip.planStatus !== "PENDING_APPROVAL" && <div className="trip-action-bar">
        {/* Dải trạng thái */}
        {editable &&
          (() => {
            const showOk = !submitBlocked && !resourcesLoading;
            const hasIssues = readinessIssues.length > 0;
            if (!showOk && !hasIssues) return null;
            return (
              <div className="trip-action-bar__status">
                {readinessIssues.map((issue) => (
                  <span key={issue.key} className="trip-action-chip is-warning">
                    <WarningIcon /> {issue.text}
                  </span>
                ))}
                {showOk && (
                  <span className="trip-action-chip is-ok">
                    <CheckCircleIcon /> Đủ điều kiện
                  </span>
                )}
              </div>
            );
          })()}

        {/* Hàng nút */}
        <div className="trip-action-bar__row">
          <span className="trip-action-bar__spacer" />
          <div className="hr-action-group">

          <Button
            type="text"
            onClick={() => go("/coordinator/trips")}
            disabled={busy}
          >
            Hủy
          </Button>

          {editable && (
            <Button
              icon={<SaveIcon />}
              loading={busy}
              disabled={
                resourcesLoading ||
                crew.assignments.isError ||
                options.isError ||
                crew.options.isError
              }
              onClick={() => void save(false)}
            >
              Lưu chặng và phân công
            </Button>
          )}

          {editable && (
            <span className="hr-action-item"
              title={
                submitBlocked
                  ? "Hoàn tất các điều kiện phía trên để gửi duyệt"
                  : undefined
              }
            >
              <Button
                className="trip-action-submit"
                icon={<SendIcon />}
                type="primary"
                loading={busy}
                disabled={
                  resourcesLoading ||
                  crew.assignments.isError ||
                  options.isError ||
                  crew.options.isError ||
                  submitBlocked
                }
                onClick={() => void save(true)}
              >
                Gửi duyệt
              </Button>
            </span>
          )}
          </div>
        </div>
      </div>}
      <Modal
        open={assignmentOpen}
        rootClassName="coordinator-scope"
        className="assignment-picker vehicle-picker crew-picker assignment-wizard"
        width={1200}
        title="Phân công xe & nhân sự"
        onCancel={() => setAssignmentOpen(false)}
        closable={false}
        keyboard={false}
        maskClosable={false}
        footer={
          <div className="assignment-wizard-footer">
            <div className="assignment-wizard-progress" aria-live="polite">
              <div className={!pendingVehicleError ? "is-ready" : "is-pending"}>
                <span>1</span><strong>Xe</strong>
                <small>{pendingFleet.length ? `${pendingFleet.length} xe · ${pendingFleet.reduce((total, vehicle) => total + vehicle.horseCount, 0)}/${requiredHorseCount} ngựa` : "Chưa chọn"}</small>
              </div>
              <div className={!pendingDriverError ? "is-ready" : "is-pending"}>
                <span>2</span><strong>Tài xế</strong>
                <small>{pendingCrew.filter((person) => person.role === "DRIVER").length}/{pendingFleet.length} tối thiểu</small>
              </div>
              <div className={!pendingEscortError ? "is-ready" : "is-pending"}>
                <span>3</span><strong>Hộ tống</strong>
                <small>{pendingCrew.filter((person) => person.role === "ESCORT").length}/{pendingFleet.length} tối thiểu</small>
              </div>
            </div>
            {pendingAssignmentError && (
              <p className="assignment-wizard-validation" role="status">
                {assignmentStep === "VEHICLE" ? pendingVehicleError : assignmentStep === "DRIVER" ? pendingDriverError : pendingAssignmentError}
              </p>
            )}
            <div className="assignment-wizard-actions">
              <Button variant="secondary" onClick={() => setAssignmentOpen(false)}>Hủy thay đổi</Button>
              {assignmentStep !== "VEHICLE" && (
                <Button variant="secondary" onClick={() => goToAssignmentStep(assignmentStep === "ESCORT" ? "DRIVER" : "VEHICLE")}>
                  Quay lại
                </Button>
              )}
              {assignmentStep === "ESCORT" ? (
                <Button type="primary" disabled={!editable || resourcesLoading || !!pendingAssignmentError} onClick={finishAssignment}>
                  Hoàn tất phân công
                </Button>
              ) : (
                <Button type="primary" disabled={!editable || resourcesLoading || !canAdvanceAssignmentStep} onClick={() => goToAssignmentStep(assignmentStep === "VEHICLE" ? "DRIVER" : "ESCORT")}>
                  Tiếp tục
                </Button>
              )}
            </div>
          </div>
        }
      >
        <nav className="assignment-wizard-steps" aria-label="Các bước phân công">
          {assignmentSteps.map((step, index) => {
            const isReady = step.key === "VEHICLE" ? !pendingVehicleError : step.key === "DRIVER" ? !pendingDriverError : !pendingEscortError;
            const unavailable = step.key === "DRIVER" ? !!pendingVehicleError : step.key === "ESCORT" ? !!pendingVehicleError || !!pendingDriverError : false;
            return (
              <button
                key={step.key}
                type="button"
                aria-current={assignmentStep === step.key ? "step" : undefined}
                disabled={unavailable}
                className={`${assignmentStep === step.key ? "is-active" : ""} ${isReady ? "is-ready" : ""}`}
                onClick={() => goToAssignmentStep(step.key)}
              >
                <span className="assignment-wizard-step-number">{isReady ? <CheckIcon /> : index + 1}</span>
                <span><small>Bước {index + 1}</small><strong>{step.label}</strong></span>
                <em>{isReady ? "Đã đủ" : assignmentStep === step.key ? "Đang chọn" : "Cần chọn"}</em>
              </button>
            );
          })}
        </nav>
        <p className="ap-hint">
          {assignmentStep === "VEHICLE"
            ? `Chọn xe và phân bổ đúng ${requiredHorseCount} ngựa. Bạn cần hoàn tất đủ xe, tài xế và hộ tống trước khi xác nhận.`
            : assignmentStep === "DRIVER"
              ? `Chọn từ ${pendingFleet.length} đến ${pendingFleet.length * 2} tài xế cho ${pendingFleet.length} xe.`
              : `Chọn từ ${pendingFleet.length} đến ${pendingFleet.length * 2} nhân sự hộ tống cho ${pendingFleet.length} xe.`}
        </p>
        {assignmentStep === "VEHICLE" && <>
        <div className="vehicle-picker-filters">
          <label className="vehicle-filter-search">
            <span>Biển số</span>
            <Input
              placeholder="Tìm theo biển số..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVehiclePage(1);
              }}
            />
          </label>
          <label>
            <span>Trạng thái</span>
            <Select
              value={vehicleStatus}
              options={[
                { value: "ALL", label: "Tất cả xe" },
                { value: "FREE", label: "Rảnh cho chuyến này" },
                { value: "BUSY", label: "Bận trong khung giờ" },
              ]}
              onChange={(value) => {
                setVehicleStatus(value);
                setVehiclePage(1);
              }}
            />
          </label>
          <label>
            <span>Gara xuất phát</span>
            <Select
              value={vehicleGarage}
              options={[{ value: "ALL", label: "Tất cả gara" }, ...garageOptions]}
              onChange={(value) => {
                setVehicleGarage(value);
                setVehiclePage(1);
              }}
            />
          </label>
          <label>
            <span>Loại xe</span>
            <Select
              value={vehicleType}
              options={[
                { value: "ALL", label: "Tất cả loại xe" },
                { value: "LIGHT", label: vehicleClassNames.LIGHT },
                { value: "MEDIUM", label: vehicleClassNames.MEDIUM },
                { value: "HEAVY", label: vehicleClassNames.HEAVY },
              ]}
              onChange={(value) => {
                setVehicleType(value);
                setVehiclePage(1);
              }}
            />
          </label>
          <label>
            <span>Sức chứa tối thiểu</span>
            <InputNumber
              min={1}
              placeholder="Số ngựa"
              value={vehicleCapacity}
              onChange={(value) => {
                setVehicleCapacity(value);
                setVehiclePage(1);
              }}
            />
          </label>
        </div>
        <div className="vehicle-picker-results">
          <div className="resource-grid">
            {!filteredVehicles.length && (
              <Empty description="Không tìm thấy phương tiện" />
            )}
            {filteredVehicles
              .slice(
                (vehiclePage - 1) * vehiclePageSize,
                vehiclePage * vehiclePageSize,
              )
              .map((v) => {
                const selectedVehicle = pendingFleet.find(
                  (vehicle) => vehicle.vehicleId === v.id,
                );
                const selected = !!selectedVehicle;
                const disabled = !editable || v.selectable === false;
                return (
                  <button
                    type="button"
                    key={v.id}
                    disabled={disabled}
                    aria-pressed={selected}
                    className={`resource-card ${selected ? "is-selected" : ""} ${disabled ? "is-disabled" : ""}`}
                    onClick={() => {
                      setPendingFleet((current) => {
                        if (selected)
                          return current.filter(
                            (vehicle) => vehicle.vehicleId !== v.id,
                          );
                        const allocated = current.reduce(
                          (total, vehicle) => total + vehicle.horseCount,
                          0,
                        );
                        return [
                          ...current,
                          {
                            vehicleId: v.id,
                            horseCount: Math.min(
                              v.capacityStalls,
                              Math.max(1, requiredHorseCount - allocated),
                            ),
                            crew: [],
                          },
                        ];
                      });
                    }}
                  >
                    <span className="resource-card-top">
                      <span className="resource-card-icon">
                        <CarIcon />
                      </span>
                      <Tag color={v.selectable ? "success" : "warning"}>
                        {v.selectable ? "Rảnh cho chuyến này" : "Bận trong khung giờ"}
                      </Tag>
                    </span>
                    <span className="resource-card-heading">
                      <strong>{v.plateOrCode}</strong>
                      <span>
                        {vehicleClassNames[v.vehicleType as VehicleClass]}
                      </span>
                    </span>
                    <span className="resource-card-info">
                      <span className="resource-card-field">
                        <span>Sức chứa</span>
                        <strong>{v.capacityStalls} ngựa</strong>
                      </span>
                      {v.approachKm != null && <span className="resource-card-field">
                        <span>Cách điểm lấy ngựa</span>
                        <strong>{v.approachKm.toLocaleString("vi-VN")} km</strong>
                      </span>}
                      {selectedVehicle && (
                        <span
                          className="resource-card-field"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <span>Số ngựa bố trí</span>
                          <InputNumber
                            min={1}
                            max={v.capacityStalls}
                            value={selectedVehicle.horseCount}
                            onChange={(value) =>
                              setPendingFleet((current) =>
                                current.map((vehicle) =>
                                  vehicle.vehicleId === v.id
                                    ? {
                                        ...vehicle,
                                        horseCount: Number(value ?? 0),
                                      }
                                    : vehicle,
                                ),
                              )
                            }
                          />
                        </span>
                      )}
                    </span>
                    <span className="resource-card-busy">
                      {vehiclePlaceText(v.place)}
                      {v.departGarage && v.departGarage.id !== v.place?.garageId && <>. Tới ngày đi sẽ ở {v.departGarage.name}</>}
                      {v.returnGarage && <>. Giao xong về {v.returnGarage.name}</>}
                    </span>
                    {v.conflicts?.map(owner=><span className="resource-card-busy" key={owner.tripId}>Trùng giờ với đơn {owner.orderCode}</span>)}
                    <span className="resource-card-choice">
                      <span className="resource-card-check">
                        {selected && <CheckIcon />}
                      </span>
                      {disabled ? "Không thể chọn" : "Chọn phương tiện"}
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
        <div className="vehicle-picker-pagination">
          <span>{filteredVehicles.length ? `${(vehiclePage - 1) * vehiclePageSize + 1}–${Math.min(vehiclePage * vehiclePageSize, filteredVehicles.length)} / ${filteredVehicles.length} xe` : "0 xe"}</span>
          {filteredVehicles.length > vehiclePageSize && <div className="assignment-page-controls" aria-label="Phân trang phương tiện">
            <Button type="text" aria-label="Trang trước" disabled={vehiclePage <= 1} onClick={() => setVehiclePage(page => Math.max(1, page - 1))}>‹</Button>
            <span>{vehiclePage} / {Math.ceil(filteredVehicles.length / vehiclePageSize)}</span>
            <Button type="text" aria-label="Trang sau" disabled={vehiclePage >= Math.ceil(filteredVehicles.length / vehiclePageSize)} onClick={() => setVehiclePage(page => Math.min(Math.ceil(filteredVehicles.length / vehiclePageSize), page + 1))}>›</Button>
          </div>}
        </div>
        </>}
        {(assignmentStep === "DRIVER" || assignmentStep === "ESCORT") && <>
        <div className="crew-picker-summary" aria-live="polite">
          <div>
            <span>Tài xế đã chọn</span>
            <strong>
              {pendingRoster
                .filter((item) => item.role === "DRIVER")
                .map((item) => personName(item.userId))
                .join(", ") || "Chưa chọn tài xế"}
            </strong>
          </div>
          <div>
            <span>Hộ tống đã chọn</span>
            <strong>
              {pendingRoster
                .filter((item) => item.role === "ESCORT")
                .map((item) => personName(item.userId))
                .join(", ") || "Chưa chọn hộ tống"}
            </strong>
          </div>
        </div>
        <div className="crew-picker-filters">
          <label>
            <span>Họ tên</span>
            <Input
              placeholder="Tìm theo tên, có hoặc không dấu..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCrewPages({ DRIVER: 1, ESCORT: 1 });
              }}
              allowClear
            />
          </label>
          <label>
            <span>Trạng thái</span>
            <Select
              value={crewStatus}
              options={[
                { value: "ALL", label: "Tất cả nhân sự" },
                { value: "FREE", label: "Rảnh cho chuyến này" },
                { value: "BUSY", label: "Bận trong khung giờ" },
              ]}
              onChange={(value) => {
                setCrewStatus(value);
                setCrewPages({ DRIVER: 1, ESCORT: 1 });
              }}
            />
          </label>
        </div>
        <p className="crew-location-note" role="note">Danh sách tự cập nhật vị trí GPS trong 24 giờ qua khi nhân sự chia sẻ trên chuyến đang chạy.</p>
        <div className="crew-picker-results">
          <div className="resource-grid">
            {!visibleCrew.length && (
              <Empty description="Không tìm thấy nhân sự" />
            )}
            {visibleCrew
              .slice(
                (crewPages[activeCrewRole] - 1) * crewPageSize,
                crewPages[activeCrewRole] * crewPageSize,
              )
              .map((p) => {
                const selected = pendingRoster.some(
                  (r) => r.userId === p.id && r.role === activeCrewRole,
                );
                const used =
                  allPendingCrew.some((r) => r.userId === p.id) && !selected;
                const roleMismatch = p.crewType !== activeCrewRole;
                const unavailable = p.selectable === false;
                const disabled =
                  !crewEditable || (!selected && (used || roleMismatch || unavailable));
                return (
                  <div key={p.id} className={`resource-card ${selected ? "is-selected" : ""} ${disabled ? "is-disabled" : ""}`}>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-pressed={selected}
                      className="crew-select-card"
                      onClick={() => {
                        setPendingCrew(current => selected ? current.filter(person=>person.userId!==p.id) : [...current,{userId:p.id,role:activeCrewRole}]);
                      }}
                    >
                    <span className="resource-card-top">
                      <span className="resource-card-icon">
                        <UserIcon />
                      </span>
                      <Tag
                        color={
                          p.selectable ? "success" : "default"
                        }
                      >
                        {p.selectable ? "Rảnh cho chuyến này" : "Bận trong khung giờ"}
                      </Tag>
                    </span>
                    <span className="resource-card-heading">
                      <strong>{p.fullName}</strong>
                      <span>
                        {p.crewType === "DRIVER"
                          ? "Tài xế"
                          : p.crewType === "ESCORT"
                            ? "Hộ tống"
                            : "Chưa có hồ sơ"}
                      </span>
                    </span>
                    <span className="resource-card-choice">
                      <span className="resource-card-check">
                        {selected && <CheckIcon />}
                      </span>
                      {disabled ? "Không thể chọn" : "Chọn nhân sự"}
                    </span>
                    </button>
                    <span className="resource-card-busy crew-last-location">
                      {p.lastLocation ? <>
                        <span>GPS gần nhất: {new Date(p.lastLocation.recordedAt).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                        <a href={`https://www.openstreetmap.org/?mlat=${p.lastLocation.latitude}&mlon=${p.lastLocation.longitude}#map=16/${p.lastLocation.latitude}/${p.lastLocation.longitude}`} target="_blank" rel="noreferrer">Xem bản đồ</a>
                      </> : <span>{crew.options.isFetching ? "Đang kiểm tra vị trí GPS…" : "Chưa ghi nhận GPS trong 24 giờ qua"}</span>}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
        <div className="crew-picker-pagination">
          <span>{visibleCrew.length ? `${(crewPages[activeCrewRole] - 1) * crewPageSize + 1}–${Math.min(crewPages[activeCrewRole] * crewPageSize, visibleCrew.length)} / ${visibleCrew.length} người` : "0 người"}</span>
          {visibleCrew.length > crewPageSize && <div className="assignment-page-controls" aria-label="Phân trang nhân sự">
            <Button type="text" aria-label="Trang trước" disabled={crewPages[activeCrewRole] <= 1} onClick={() => setCrewPages(pages => ({ ...pages, [activeCrewRole]: Math.max(1, pages[activeCrewRole] - 1) }))}>‹</Button>
            <span>{crewPages[activeCrewRole]} / {Math.ceil(visibleCrew.length / crewPageSize)}</span>
            <Button type="text" aria-label="Trang sau" disabled={crewPages[activeCrewRole] >= Math.ceil(visibleCrew.length / crewPageSize)} onClick={() => setCrewPages(pages => ({ ...pages, [activeCrewRole]: Math.min(Math.ceil(visibleCrew.length / crewPageSize), pages[activeCrewRole] + 1) }))}>›</Button>
          </div>}
        </div>
        </>}
      </Modal>
    </div>
  );
}
