'use client';

import { useState, useEffect, useMemo } from 'react';
import useSWR from 'swr';
import DepartmentCarousel from '@/components/Org/Departments/DepartmentCarousel';
import DepartmentList from '@/components/Org/Departments/DepartmentList';
import AddDepartmentForm from '@/components/Org/Departments/AddDepartmentForm';
// import DepartmentList from '@/components/Org/Departments/DepartmentList';
import DataTable, { Column } from '@/components/shared/table/DataTable';
import Pagination from '@/components/shared/table/pagination';
import { Button } from '@/components/ui/button';
import { Search, MoreVertical, Edit, Trash2 } from 'lucide-react';
import Link from "next/link";
import { ListView } from '@/components/shared/table/DataTableFilter';
import { shouldSuppressUserFacingApiError } from '@/framework/api-errors';
import { processRequestOfflineAuth } from '@/framework/offline-https';
import { API_ENDPOINTS } from '@/framework/api-endpoints';
import { getApiErrorMessagesString } from '@/utils/api-error';
import { toast } from 'react-toastify';
import Cookies from "js-cookie";
import { getRolesFromUser, isTenantAdmin } from "@/utils/permissions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import SuccessModal from '@/components/shared/SuccessModal';


interface Department {
  id: string;
  code: string;
  name: string;
  color: string;
  textColor: string;
  borderColor: string;
  employeeCount: number;
  dateCreated: string;
  status: 'Active' | 'Inactive';
  image: string;
  description?: string;
  [key: string]: string | number | boolean | undefined;
}

// Helper function to generate color classes based on department name
const getDepartmentColors = (name: string, index: number) => {
  const colors = [
    { color: 'bg-blue-800', textColor: 'text-blue-800', borderColor: 'border-blue-800' },
    { color: 'bg-green-600', textColor: 'text-green-600', borderColor: 'border-green-600' },
    { color: 'bg-red-600', textColor: 'text-red-600', borderColor: 'border-red-600' },
    { color: 'bg-yellow-500', textColor: 'text-yellow-500', borderColor: 'border-yellow-500' },
    { color: 'bg-purple-600', textColor: 'text-purple-600', borderColor: 'border-purple-600' },
    { color: 'bg-indigo-600', textColor: 'text-indigo-600', borderColor: 'border-indigo-600' },
    { color: 'bg-pink-600', textColor: 'text-pink-600', borderColor: 'border-pink-600' },
  ];
  return colors[index % colors.length];
};

// Helper function to generate department code from name
const generateDepartmentCode = (name: string): string => {
  if (!name) return 'DP';
  const words = name.split(' ');
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return name.substring(0, 2).toUpperCase();
};

// Helper function to format date
const formatDate = (date: string | Date): string => {
  if (!date) return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

// Helper function to validate and format image URL
const formatImageUrl = (imageUrl: string | undefined | null): string => {
  if (!imageUrl) {
    return '/assets/department/department-bg.jpg';
  }

  // If it's already a valid absolute URL
  if (imageUrl.startsWith('http://') || imageUrl.startsWith('https://')) {
    return imageUrl;
  }

  // If it's a relative path starting with /
  if (imageUrl.startsWith('/')) {
    return imageUrl;
  }

  // If it's just a filename (like "1705295469684.jpeg"), we need to construct a valid URL
  // This assumes the backend serves images from a specific endpoint
  // You may need to adjust this based on your backend API structure
  // For now, we'll use a default placeholder if it's just a filename
  if (imageUrl.match(/^[^/\\]+\.(jpg|jpeg|png|gif|webp)$/i)) {
    // It's just a filename - use default placeholder
    // TODO: If your backend serves images, construct the full URL here
    // Example: return `${process.env.NEXT_PUBLIC_API_URL}/uploads/${imageUrl}`;
    return '/assets/department/department-bg.jpg';
  }

  // Default fallback
  return '/assets/department/department-bg.jpg';
};

// Helper function to map API department data to Department type
const mapApiToDepartment = (dept: any, index: number): Department => {
  const name = dept.name || dept.department_name || 'Unnamed Department';
  const colors = getDepartmentColors(name, index);
  const code = dept.code || dept.code || generateDepartmentCode(name);
  const employeeCount = dept.userCount ?? dept.employee_count ?? dept.employeeCount ?? dept.users?.length ?? dept.employees?.length ?? 0;
  const rawStatus = dept.status || (dept.is_active !== false ? 'Active' : 'Inactive');
  const status = String(rawStatus).toLowerCase() === 'inactive' ? 'Inactive' : 'Active';
  const dateCreated = formatDate(dept.created_at || dept.dateCreated || dept.createdAt || new Date());
  const image = formatImageUrl(dept.image || dept.image_url || dept.imageUrl);
  const description = dept.description || dept.departmentDescription || "";
  const id = String(dept.id || dept._id || index + 1);

  return {
    id,
    code,
    name,
    ...colors,
    employeeCount,
    dateCreated,
    status: status as 'Active' | 'Inactive',
    image,
    description,
  };
};

function departmentsListFromResponse(res: unknown): Record<string, unknown>[] {
  if (!res) return [];
  const r = res as { data?: unknown };
  if (Array.isArray(r.data)) return r.data as Record<string, unknown>[];
  const nested = r.data as { data?: unknown[] } | undefined;
  if (Array.isArray(nested?.data)) return nested.data as Record<string, unknown>[];
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  return [];
}
const departmentSlug = (name: string) => name.trim().toLowerCase().replace(/\s+/g, "-");

// Create columns function that accepts handlers
const createColumns = (
  onEdit: (department: Department) => void,
  onDelete: (department: Department) => void,
  canMutate: boolean
): Column<Department>[] => [
  {
    header: "S/N",
    render(row, index = 0) {
      return (
        <p className="font-semibold text-xs text-[#737373]">
          {(index ?? 0) + 1}
        </p>
      );
    },
  },
  {
    header: "Department Name",
    render(row) {
      return (
        <Link
          href={`/dashboard/departments/${departmentSlug(row.name)}`}
          className="font-semibold text-xs text-[#003465] hover:underline"
        >
          {row.name}
        </Link>
      );
    },
  },
  { header: "No. of Employee", key: "employeeCount" },
  { header: "Date Created", key: "dateCreated" },
  {
    header: "Status",
    render(row) {
      return (
        <p
          className={`font-semibold text-xs ${
            row.status.toLowerCase() === "active"
              ? "text-[#3FA907]"
              : "text-[#EC0909]"
          }`}
        >
          {row.status}
        </p>
      );
    },
  },
  ...(canMutate
    ? [
        {
          header: "Actions",
          render(row) {
            return (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex items-center justify-center px-2 py-1 rounded-[2px] border border-[#BFBFBF] bg-[#EDF0F6] hover:bg-[#D9DDE5] transition-colors relative z-10"
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  >
                    <MoreVertical className="text-black size-5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="bg-white border border-gray-200 shadow-lg z-[100]">
                  <DropdownMenuItem
                    onClick={() => onEdit(row)}
                    className="cursor-pointer flex items-center gap-2"
                  >
                    <Edit className="size-4" />
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onDelete(row)}
                    className="cursor-pointer flex items-center gap-2 text-red-600 focus:text-red-600"
                  >
                    <Trash2 className="size-4" />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            );
          },
        } as Column<Department>,
      ]
    : []),
];

export default function DepartmentPage() {
  const [showForm, setShowForm] = useState(false);
  const [recentlyViewedDepartment, setRecentlyViewedDepartment] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(0);
  const [selectedDepartment, setSelectedDepartment] = useState<Department | null>(null);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState<{
    name?: string;
    code?: string;
    status?: 'Active' | 'Inactive';
    employeeCount?: number;
    description?: string;
    departmentDescription?: string;
  }>({});
  const [successModal, setSuccessModal] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: "Success",
    message: "",
  });
  const [canMutateDepartments, setCanMutateDepartments] = useState(false);
  const [isRoleResolved, setIsRoleResolved] = useState(false);

  useEffect(() => {
    const userJson = Cookies.get("user");
    let user: { roles?: string[]; role?: string } | null = null;
    try {
      user = userJson ? JSON.parse(userJson) : null;
    } catch {
      user = null;
    }
    const roles = getRolesFromUser(user);
    setCanMutateDepartments(isTenantAdmin(roles));
    setIsRoleResolved(true);
  }, []);

  const denyMutation = () => {
    toast.error("Access denied. You don't have permission to modify departments.", {
      toastId: "departments-mutate-denied",
      autoClose: 5000,
    });
  };

  const { data: departmentsResponse, isLoading, mutate: mutateDepartments } = useSWR(
    API_ENDPOINTS.GET_DEPARTMENTS,
    async (url: string) => processRequestOfflineAuth("get", url),
    {
      revalidateOnFocus: true,
      refreshInterval: 30000,
      dedupingInterval: 5000,
      onError: (error: { response?: { status?: number } }) => {
        if (shouldSuppressUserFacingApiError(error)) {
          console.warn("Departments: backend unreachable, using cache or empty list");
          return;
        }
        console.error("Failed to load departments:", error);
        if (error?.response?.status === 403) {
          toast.error("Access denied. Please check your permissions or contact your administrator.", {
            toastId: "departments-403-error",
            autoClose: 5000,
          });
        } else if (error?.response?.status === 401) {
          toast.error("Authentication failed. Please log in again.", {
            toastId: "departments-401-error",
            autoClose: 5000,
          });
        } else {
          toast.error("Failed to load departments data", { toastId: "departments-load-error" });
        }
      },
    }
  );

  const baseDepartments = useMemo(() => {
    const depts = departmentsListFromResponse(departmentsResponse);
    if (depts.length === 0) return [];
    return depts.map((d, i) => mapApiToDepartment(d, i));
  }, [departmentsResponse]);

  const departments = useMemo(() => {
    if (!recentlyViewedDepartment) return baseDepartments;
    const recent = baseDepartments.find((d) => d.id === recentlyViewedDepartment);
    if (!recent) return baseDepartments;
    return [recent, ...baseDepartments.filter((d) => d.id !== recentlyViewedDepartment)];
  }, [baseDepartments, recentlyViewedDepartment]);

  useEffect(() => {
    const recent = localStorage.getItem("recentlyViewedDepartment");
    if (recent) {
      setRecentlyViewedDepartment(recent);
    }
  }, []);

  // Ensure body scroll is restored when modals close
  useEffect(() => {
    if (!isEditModalOpen && !isDeleteModalOpen && !isViewModalOpen) {
      // Small delay to ensure modal animation completes
      const timer = setTimeout(() => {
        document.body.style.overflow = '';
        document.body.style.paddingRight = '';
        // Remove any lingering overlays
        const overlays = document.querySelectorAll('[data-radix-portal]');
        overlays.forEach((overlay) => {
          const element = overlay as HTMLElement;
          if (element.style.pointerEvents === 'none' || element.getAttribute('data-state') === 'closed') {
            element.style.pointerEvents = '';
          }
        });
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [isEditModalOpen, isDeleteModalOpen, isViewModalOpen]);

  const handlePageClick = (event: { selected: number }) => {
    setCurrentPage(event.selected);
  };

  // Filter departments based on search
  const filteredDepartments = departments.filter((dept) => {
    if (!search) return true;
    const searchLower = search.toLowerCase();
    return (
      dept.name.toLowerCase().includes(searchLower) ||
      dept.code.toLowerCase().includes(searchLower) ||
      (dept.description && dept.description.toLowerCase().includes(searchLower))
    );
  });

  // Handle department card click
  const handleDepartmentClick = (departmentId: string) => {
    localStorage.setItem('recentlyViewedDepartment', departmentId);
    setRecentlyViewedDepartment(departmentId);
    // Navigation will be handled by the Link component in DepartmentCard
  };

  const handleViewDepartment = (department: Department) => {
    setSelectedDepartment(department);
    setIsViewModalOpen(true);
  };

  const handleEditFromView = () => {
    setIsViewModalOpen(false);
    if (selectedDepartment) {
      const normalizedStatus = String(selectedDepartment.status).toLowerCase() === 'inactive' ? 'Inactive' : 'Active';
      setEditFormData({
        name: selectedDepartment.name,
        code: selectedDepartment.code,
        status: normalizedStatus,
        employeeCount: selectedDepartment.employeeCount,
        description: selectedDepartment.description,
        departmentDescription: selectedDepartment.description || "",
      });
      setIsEditModalOpen(true);
    }
  };

  const handleCreateDepartment = () => {
    if (!canMutateDepartments) {
      denyMutation();
      return;
    }
    setShowForm(true);
  };

  const handleFormSubmit = async (newDepartment: any) => {
    if (!canMutateDepartments) {
      denyMutation();
      return;
    }
    try {
      // Prepare the data for API
      const departmentData = {
        name: String(newDepartment.name),
        code: newDepartment.code || generateDepartmentCode(newDepartment.name),
        description: newDepartment.departmentDescription || newDepartment.description || "",
        status: newDepartment.status === 'Inactive' ? 'inactive' : 'active',
      };

      // Make API call to create department using POST to /tenant/department
      const response = await processRequestOfflineAuth("post", API_ENDPOINTS.GET_DEPARTMENTS, departmentData);
      
      // Handle response
      if (response?.data || response) {
        toast.success("Department created successfully", { toastId: "department-create-success" });
        setShowForm(false);
        setSuccessModal({ open: true, title: "Success", message: "Department created successfully." });
        await mutateDepartments();
      } else {
        throw new Error("Unexpected response from server");
      }
    } catch (error: any) {
      console.error("Failed to create department:", error);
      const errorText = getApiErrorMessagesString(error, "Failed to create department.");
      toast.error(errorText, {
        toastId: "department-create-error",
        autoClose: 7000,
      });
    }
  };

  const handleFormCancel = () => {
    setShowForm(false);
  };

  // Handle edit
  const handleEdit = (department: Department) => {
    if (!canMutateDepartments) {
      denyMutation();
      return;
    }
    setSelectedDepartment(department);
    const normalizedStatus = String(department.status).toLowerCase() === 'inactive' ? 'Inactive' : 'Active';
    setEditFormData({
      name: department.name,
      code: department.code,
      status: normalizedStatus,
      employeeCount: department.employeeCount,
      departmentDescription: department.description || "",
    });
    setIsEditModalOpen(true);
  };

  // Handle delete
  const handleDelete = (department: Department) => {
    if (!canMutateDepartments) {
      denyMutation();
      return;
    }
    setSelectedDepartment(department);
    setIsDeleteModalOpen(true);
  };

  // Confirm delete
  const confirmDelete = async () => {
    if (!selectedDepartment) return;
    if (!canMutateDepartments) {
      denyMutation();
      return;
    }
    
    try {
      // Make API call to delete department
      await processRequestOfflineAuth("delete", `${API_ENDPOINTS.GET_DEPARTMENTS}/${selectedDepartment.id}`);
      
      toast.success("Department deleted successfully", { toastId: "department-delete-success" });
      setIsDeleteModalOpen(false);
      setSelectedDepartment(null);
      await mutateDepartments();
    } catch (error: any) {
      console.error("Failed to delete department:", error);
      const apiMessage = getApiErrorMessagesString(
        error,
        "Failed to delete department."
      );
      const lower = apiMessage.toLowerCase();
      const stillInUse =
        error?.response?.status === 409 ||
        lower.includes("still in use") ||
        lower.includes("cannot delete resource");

      const errorText = stillInUse
        ? `Cannot delete "${selectedDepartment.name}" because it is still in use. Remove or reassign employees linked to this department, then try again.`
        : apiMessage;

      toast.error(errorText, {
        toastId: "department-delete-error",
        autoClose: 8000,
      });
      // Keep delete modal open so the user can cancel after reading the message.
    }
  };

  // Handle edit save
  const handleEditSave = async (updatedData: Partial<Department>) => {
    if (!selectedDepartment) return;
    if (!canMutateDepartments) {
      denyMutation();
      return;
    }
    
    try {
      // Prepare the data for API
      const departmentData = {
        name: updatedData.name || selectedDepartment.name,
        code: updatedData.code || selectedDepartment.code,
        description: updatedData.departmentDescription || "",
        status: updatedData.status?.toLowerCase() === 'inactive' ? 'inactive' : 'active',
      };

      // Make API call to update department using PATCH
      const response = await processRequestOfflineAuth("patch", `${API_ENDPOINTS.GET_DEPARTMENTS}/${selectedDepartment.id}`, departmentData);
      
      if (response?.data || response) {
        toast.success("Department updated successfully", { toastId: "department-update-success" });
        setIsEditModalOpen(false);
        setSuccessModal({ open: true, title: "Success", message: "Department updated successfully." });
        await mutateDepartments();
      } else {
        throw new Error("Unexpected response from server");
      }
    } catch (error: any) {
      console.error("Failed to update department:", error);
      const errorText = getApiErrorMessagesString(error, "Failed to update department.");
      toast.error(errorText, {
        toastId: "department-update-error",
        autoClose: 7000,
      });
    }
  };

  // Create columns with handlers
  const columns = createColumns(handleEdit, handleDelete, canMutateDepartments);

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Hero Section */}
      <div 
        className="relative h-64 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: `url('/assets/department/department-bg.jpg')`,
          backgroundColor: '#003465',
        }}
      >
        <div className="absolute inset-0 bg-[#003465] bg-opacity-80"></div>
        <div className="relative w-full px-4 md:px-6 lg:px-8 h-full flex flex-col justify-center">
          <h1 className="text-white text-4xl font-bold text-center">Departments</h1>
          <p className="text-white text-center mt-2">
            Manage and organize your healthcare departments efficiently
          </p>
        </div>
      </div>

      {/* Main Content */}
      <div className="w-full px-4 md:px-6 lg:px-8 py-12">
        <h2 className="text-3xl font-bold mb-8">Departments</h2>

        {/* Department Cards Carousel */}
        <div className="mb-8">
        <DepartmentCarousel
          departments={departments}
          onDepartmentClick={handleDepartmentClick}
          onViewClick={handleViewDepartment}
          recentlyViewedId={recentlyViewedDepartment}
        />
        </div>

        {/* Department List/Form Section */}
        <div className="w-full pb-8">

          {showForm ? (
            <AddDepartmentForm
              onSubmit={handleFormSubmit}
              onCancel={handleFormCancel}
            />
          ) : (
            <section className="w-full py-4 p-4 md:p-6 shadow-[0px_0px_4px_1px_#0000004D] rounded-md mx-2 md:mx-4 relative z-0">
              <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 sm:gap-5 border-b border-[#D9D9D9] h-auto sm:h-[90px] py-4 sm:py-0">
                <h2 className="text-xl font-semibold text-black">Department List</h2>
                {isRoleResolved && canMutateDepartments && (
                  <Button
                    onClick={handleCreateDepartment}
                    className="px-4 py-2 bg-[#003465] text-white rounded hover:bg-[#003465]/90 w-full sm:w-auto font-medium"
                  >
                    Add Department
                  </Button>
                )}
              </header>
              <div className="py-[30px] flex flex-col sm:flex-row justify-between gap-4 sm:gap-10">
                <ListView pageSize={pageSize} setPageSize={setPageSize} />
                <div className="relative w-full sm:w-auto">
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search data..."
                    className="py-[10px] px-5 pr-11 rounded-[30px] min-w-[200px] sm:min-w-[318px] bg-[#E6EBF0] w-full font-medium text-sm text-[#4F504F] border-[0.2px] border-[#F9F9F9] outline-none"
                  />
                  <Search className="size-5 text-[#999999] absolute right-4 top-1/2 -translate-y-1/2" />
                </div>
              </div>
              {isLoading ? (
                <div className="flex items-center justify-center py-20 text-gray-500">
                  <p className="text-lg">Loading departments...</p>
                </div>
              ) : filteredDepartments.length > 0 ? (
                <>
                  <div className="w-full -mx-2 md:mx-0 relative z-0">
                    <DataTable columns={columns as any} data={filteredDepartments as any} />
                  </div>
                  <div className="mt-4">
              <Pagination
                dataLength={filteredDepartments.length}
                numOfPages={Math.ceil(filteredDepartments.length / pageSize)}
                pageSize={pageSize}
                handlePageClick={handlePageClick}
              />
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-center py-20 text-gray-500">
                  <p className="text-lg">No departments found</p>
                </div>
              )}
            </section>

          )}
        </div>

        {/* Edit Modal */}
        <AlertDialog 
          open={isEditModalOpen} 
          onOpenChange={(open) => {
            setIsEditModalOpen(open);
            if (!open) {
              // Reset state when modal closes (cancel or outside click)
              setTimeout(() => {
                setSelectedDepartment(null);
                setEditFormData({});
                // Force cleanup of any lingering overlays
                const overlays = document.querySelectorAll('[data-radix-portal]');
                overlays.forEach((overlay) => {
                  const element = overlay as HTMLElement;
                  if (element.getAttribute('data-state') === 'closed') {
                    element.remove();
                  }
                });
              }, 150); // Small delay to ensure modal animation completes
            }
          }}
        >
          <AlertDialogContent className="bg-white max-w-2xl max-h-[90vh] overflow-y-auto !z-[110]">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-xl font-semibold text-black">
                Edit Department
              </AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-[#737373] pt-2">
                Update department information for{" "}
                <span className="font-semibold">
                  {selectedDepartment?.name}
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="py-4 space-y-6">
              <div className="flex flex-col space-y-6 md:flex-row md:space-y-0 md:space-x-6">
                <div className="flex-1">
                  <label className="block text-base text-black font-normal mb-2">
                    Department name
                  </label>
                  <input
                    type="text"
                    placeholder="Enter here"
                    value={editFormData.name || ""}
                    onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                    className="w-full h-14 p-3 border border-[#737373] rounded focus:outline-none focus:ring-2 focus:ring-[#003465]"
                  />
                </div>
              </div>
              
              <div>
                <label className="block text-base text-black font-normal mb-2">
                  Department Description
                </label>
                <textarea
                  placeholder="Your Message"
                  value={editFormData.departmentDescription || ""}
                  onChange={(e) => setEditFormData({ ...editFormData, departmentDescription: e.target.value })}
                  className="w-full p-3 min-h-52 border border-[#737373] rounded focus:outline-none focus:ring-2 focus:ring-[#003465]"
                />
              </div>
              
              <div>
                <h3 className="block text-base text-black font-normal mb-2">Status</h3>
                <div className="flex items-center space-x-4">
                  <div className="flex items-center space-x-2">
                    <input
                      type="radio"
                      name="edit-status"
                      id="edit-active"
                      checked={String(editFormData.status).toLowerCase() !== 'inactive'}
                      onChange={() => setEditFormData({ ...editFormData, status: 'Active' })}
                      className="accent-green-600 w-6 h-6 rounded"
                    />
                    <label htmlFor="edit-active">Active</label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <input
                      type="radio"
                      name="edit-status"
                      id="edit-inactive"
                      checked={String(editFormData.status).toLowerCase() === 'inactive'}
                      onChange={() => setEditFormData({ ...editFormData, status: 'Inactive' })}
                      className="accent-green-600 w-6 h-6 rounded"
                    />
                    <label htmlFor="edit-inactive">Inactive</label>
                  </div>
                </div>
              </div>
            </div>
            <AlertDialogFooter className="flex space-x-4 pt-4">
              <AlertDialogCancel
                onClick={() => {
                  setIsEditModalOpen(false);
                }}
                className="border border-[#EC0909] text-[#EC0909] hover:bg-[#ec090922] py-8 px-16 text-md rounded"
              >
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  handleEditSave(editFormData);
                }}
                className="bg-[#003465] hover:bg-[#0d2337] text-white py-8 px-16 text-md rounded"
              >
                Submit
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* View Department Modal */}
        <AlertDialog open={isViewModalOpen} onOpenChange={setIsViewModalOpen}>
          <AlertDialogContent className="bg-white max-w-2xl max-h-[90vh] overflow-y-auto !z-[110] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <AlertDialogHeader className="text-center pb-4">
              <AlertDialogTitle className="text-2xl font-semibold text-black">
                Department Details
              </AlertDialogTitle>
            </AlertDialogHeader>
            {selectedDepartment && (
              <div className="space-y-6 py-2">
                {/* Department Name Section */}
                <div className="flex flex-col items-center space-y-4 pb-6 border-b border-gray-200">
                  <div className="text-center">
                    <h3 className="text-2xl font-bold text-[#003465] mb-2">
                      {selectedDepartment.name}
                    </h3>
                    <span
                      className={`inline-block px-4 py-2 rounded-full text-sm font-semibold ${
                        selectedDepartment.status.toLowerCase() === "active"
                          ? "bg-green-100 text-green-800 border border-green-300"
                          : "bg-red-100 text-red-800 border border-red-300"
                      }`}
                    >
                      {selectedDepartment.status}
                    </span>
                  </div>
                </div>

                {/* Description Section */}
                {selectedDepartment.description && (
                  <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                    <label className="block text-sm font-semibold text-gray-700 mb-2 uppercase tracking-wide">
                      Description
                    </label>
                    <p className="text-base text-gray-800 leading-relaxed whitespace-pre-wrap">
                      {selectedDepartment.description}
                    </p>
                  </div>
                )}

                {/* Details Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Employee Count */}
                  <div className="bg-blue-50 rounded-lg p-4 border border-blue-100">
                    <label className="block text-xs font-semibold text-blue-700 mb-2 uppercase tracking-wide">
                      Employees
                    </label>
                    <p className="text-2xl font-bold text-[#003465]">
                      {selectedDepartment.employeeCount}
                    </p>
                    <p className="text-sm text-gray-600 mt-1">Total staff members</p>
                  </div>

                  {/* Date Created */}
                  <div className="bg-purple-50 rounded-lg p-4 border border-purple-100">
                    <label className="block text-xs font-semibold text-purple-700 mb-2 uppercase tracking-wide">
                      Date Created
                    </label>
                    <p className="text-lg font-semibold text-gray-900">
                      {selectedDepartment.dateCreated}
                    </p>
                    <p className="text-sm text-gray-600 mt-1">Establishment date</p>
                  </div>
                </div>
              </div>
            )}
            <AlertDialogFooter className="pt-4 border-t border-gray-200 mt-4">
              <AlertDialogCancel
                onClick={() => {
                  setIsViewModalOpen(false);
                  setSelectedDepartment(null);
                }}
                className="w-full sm:w-auto border border-[#D9D9D9] text-[#737373] hover:bg-gray-50 px-8 py-2"
              >
                Close
              </AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Delete Warning Modal */}
        <AlertDialog open={isDeleteModalOpen} onOpenChange={setIsDeleteModalOpen}>
          <AlertDialogContent className="bg-white max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-xl font-semibold text-black">
                Delete Department
              </AlertDialogTitle>
              <AlertDialogDescription className="text-sm text-[#737373] pt-2">
                Are you sure you want to delete{" "}
                <span className="font-semibold text-black">
                  {selectedDepartment?.name}
                </span>
                ? This action cannot be undone and will remove all associated data.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel
                onClick={() => {
                  setIsDeleteModalOpen(false);
                  setSelectedDepartment(null);
                }}
                className="border border-[#D9D9D9] text-[#737373] hover:bg-gray-50"
              >
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={confirmDelete}
                className="bg-[#EC0909] hover:bg-[#D40808] text-white"
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <SuccessModal
          open={successModal.open}
          onOpenChange={(open) => setSuccessModal((s) => ({ ...s, open }))}
          title={successModal.title}
          message={successModal.message}
        />
      </div>
    </div>
  );
}