'use client';

import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Trash2, UserPlus, Users } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

const addMemberSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  email: z.string().trim().email('Valid email is required'),
  role: z.enum(['OWNER', 'ADMIN', 'VIEWER', 'RECIPIENT']),
  password: z.string().min(8, 'Min 8 characters').or(z.literal('')).optional(),
});

export default function TeamSettingsPage() {
  const { session } = useAuth();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');

  const canManage = ['OWNER', 'ADMIN'].includes(session?.role);
  const isOwner = session?.role === 'OWNER';

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(addMemberSchema),
    defaultValues: { role: 'VIEWER', password: '' },
  });

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/org/members');
      setMembers(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMembers();
  }, [loadMembers, session?.activeOrganization?.id]);

  async function onAddMember(values) {
    setActionError('');
    try {
      const payload = {
        ...values,
        ...(values.password ? { password: values.password } : { password: 'TempPassword123!' }),
      };
      await apiFetch('/api/org/members', { method: 'POST', body: payload });
      reset({ fullName: '', email: '', role: 'VIEWER', password: '' });
      await loadMembers();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function onRoleChange(memberId, role) {
    setActionError('');
    try {
      await apiFetch(`/api/org/members/${memberId}`, { method: 'PATCH', body: { role } });
      await loadMembers();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function onRemoveMember(memberId) {
    setActionError('');
    try {
      await apiFetch(`/api/org/members/${memberId}`, { method: 'DELETE' });
      await loadMembers();
    } catch (err) {
      setActionError(err.message);
    }
  }

  return (
    <DashboardShell>
      <div className="space-y-6">
        {actionError ? (
          <div className="rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-xs font-medium text-destructive">
            {actionError}
          </div>
        ) : null}

        {canManage ? (
          <Card>
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-4">
              <div className="saas-icon-pill">
                <UserPlus className="h-4 w-4" />
              </div>
              <div>
                <CardTitle>Add Organization Member</CardTitle>
                <CardDescription>Assign OWNER, ADMIN, VIEWER, or RECIPIENT access</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit(onAddMember)} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input id="fullName" placeholder="Jane Doe" {...register('fullName')} />
                  {errors.fullName ? <p className="text-xs text-destructive">{errors.fullName.message}</p> : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" placeholder="jane@company.com" {...register('email')} />
                  {errors.email ? <p className="text-xs text-destructive">{errors.email.message}</p> : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="role">Role</Label>
                  <Select id="role" className="text-sm font-normal" {...register('role')}>
                    {isOwner ? <option value="OWNER">OWNER</option> : null}
                    <option value="ADMIN">ADMIN</option>
                    <option value="VIEWER">VIEWER</option>
                    <option value="RECIPIENT">RECIPIENT</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="password">Initial Password</Label>
                  <div className="flex gap-2">
                    <Input id="password" type="password" placeholder="Min 8 chars" {...register('password')} />
                    <Button type="submit" disabled={isSubmitting}>
                      {isSubmitting ? 'Adding...' : 'Add'}
                    </Button>
                  </div>
                  {errors.password ? <p className="text-xs text-destructive">{errors.password.message}</p> : null}
                </div>
              </form>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader className="flex flex-row items-center gap-2.5 space-y-0 pb-3">
            <div className="saas-icon-pill h-8 w-8">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Active Members</CardTitle>
              <CardDescription>{members.length} member(s)</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-4 text-sm text-muted-foreground">Loading members...</p>
            ) : error ? (
              <p className="text-sm text-destructive">{error}</p>
            ) : members.length === 0 ? (
              <p className="text-sm text-muted-foreground">No members found.</p>
            ) : (
              <div className="divide-y divide-border">
                {members.map((m) => {
                  const targetIsOwner = m.role === 'OWNER';
                  const allowEdit = canManage && (isOwner || !targetIsOwner);

                  return (
                    <div key={m.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">{m.user.fullName}</p>
                        <p className="text-xs text-muted-foreground">{m.user.email}</p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        {allowEdit ? (
                          <Select
                            aria-label={`Change role for ${m.user.fullName}`}
                            wrapperClassName="w-32"
                            className="h-8 text-xs font-semibold"
                            value={m.role}
                            onChange={(e) => onRoleChange(m.id, e.target.value)}
                          >
                            {isOwner ? <option value="OWNER">OWNER</option> : null}
                            <option value="ADMIN">ADMIN</option>
                            <option value="VIEWER">VIEWER</option>
                            <option value="RECIPIENT">RECIPIENT</option>
                          </Select>
                        ) : (
                          <Badge variant="secondary">{m.role}</Badge>
                        )}

                        {allowEdit && m.user.id !== session?.user?.id ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onRemoveMember(m.id)}
                            aria-label={`Remove ${m.user.fullName}`}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
