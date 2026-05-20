import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';

const router = Router();

function signToken(payload: object): string {
  const secret = process.env.JWT_SECRET || 'decoydna_super_secret';
  return jwt.sign(payload, secret, { expiresIn: '7d' });
}

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    const token = signToken({
      userId: user.id,
      orgId: user.orgId,
      email: user.email,
      role: user.role
    });

    return res.json({
      token,
      user: { id: user.id, email: user.email, role: user.role, orgId: user.orgId }
    });
  } catch (err: any) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed' });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { email, password, orgName } = req.body;
    if (!email || !password || !orgName) {
      return res.status(400).json({ error: 'Email, password, and orgName are required' });
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return res.status(409).json({ error: 'Email already registered' });

    const org = await prisma.organization.create({ data: { name: orgName } });
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        orgId: org.id,
        role: 'admin'
      }
    });

    const token = signToken({
      userId: user.id,
      orgId: user.orgId,
      email: user.email,
      role: user.role
    });

    return res.status(201).json({
      token,
      user: { id: user.id, email: user.email, role: user.role, orgId: user.orgId }
    });
  } catch (err: any) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Registration failed' });
  }
});

export default router;
